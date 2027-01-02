import { execFileSync } from "node:child_process";
import { type Page, expect, test as base } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";
import { h3Clip, h3Shot, wanClip } from "./footage.ts";

const test = base.extend<{
  studio: Awaited<ReturnType<typeof startGenerator>>;
}>({
  studio: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("backend"));
    generator.release();
    const app = await startStudio(info.outputPath("library"), generator.url);
    try {
      generator.outputOverrides.set(
        1,
        await h3Clip(info.outputPath("d1.mp4"), "512x288", "blue"),
      );
      generator.outputOverrides.set(
        2,
        await wanClip(info.outputPath("d2.mp4"), "512:288", 17),
      );
      await page.goto(app.url);
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      const { id } = await (
        await page.request.post(`${app.url}/api/projects`, {
          data: { name: "Harbour" },
        })
      ).json();
      const endpoint = `${app.url}/api/projects/${id}`;
      const board = await page.request.post(`${endpoint}/storyboard`, {
        data: {
          ...blankStoryboard(),
          filmPreset: "wide-large",
          shots: [
            {
              ...blankShot(),
              ...(await h3Shot(page, endpoint, "Rain on a stone pier", 4)),
            },
            { ...blankShot(), profile: "wan-text@1", prompt: "A boat rocks" },
          ],
        },
      });
      expect(board.ok()).toBeTruthy();
      await page.goto(`${app.url}?project=${id}`);
      await button("Render").click();
      await button("Render draft").click();
      await button("Review cut").click({ timeout: 60000 });
      await use(generator);
    } finally {
      await app.stop();
      await generator.stop();
    }
  },
});

async function audio(page: Page, file: string) {
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download draft" }).click();
  await (await download).saveAs(file);
  const pcm = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      file,
      "-ac",
      "1",
      "-ar",
      "8000",
      "-f",
      "s16le",
      "pipe:1",
    ],
    { timeout: 60000 },
  );
  return (start: number, end: number) => {
    let peak = 0;
    for (let i = Math.round(start * 8000); i < Math.round(end * 8000); i++)
      peak = Math.max(peak, Math.abs(pcm.readInt16LE(i * 2)));
    return peak;
  };
}

async function edit(page: Page, action: string) {
  const player = page.getByLabel("Draft player");
  const prior = await player.getAttribute("src");
  await page.getByRole("button", { name: action, exact: true }).click();
  await expect(player).not.toHaveAttribute("src", prior ?? "", {
    timeout: 60000,
  });
  await expect
    .poll(() => player.evaluate((v: HTMLVideoElement) => v.duration))
    .toBeCloseTo(5, 2);
}

test("carry adjacent unused ambience into an otherwise empty shot and restore the silent cut", async ({
  page,
  studio,
}, info) => {
  const before = await audio(page, info.outputPath("d.mp4"));
  expect(before(4.2, 4.8)).toBeLessThan(10);
  await page.getByRole("tab", { name: "Audio" }).click();
  await page.getByRole("button", { name: "Check audio" }).click();
  await expect(page.getByLabel("Audio review")).toContainText("Level jump");
  const review = page.getByLabel("Audio review");
  await expect(review.getByRole("status")).toContainText("Audio · Fail");
  await expect(review.getByRole("status")).toContainText("audio@2");
  await expect(
    review.getByRole("listitem").filter({ hasText: "Level jump" }),
  ).toContainText("Fail");
  await page.getByText("Adjust sound", { exact: true }).click();
  await page.getByLabel("Mix shot").selectOption("1");
  await page.getByLabel("Continue ambience from shot 1").check();
  await edit(page, "Apply sound");
  const after = await audio(page, info.outputPath("e.mp4"));
  expect(after(4.2, 4.8)).toBeGreaterThan(1000);
  expect(after(3.98, 4.02)).toBeGreaterThan(1000);
  await page.getByRole("tab", { name: "Audio" }).click();
  await page.getByRole("button", { name: "Check audio" }).click();
  await expect(page.getByLabel("Audio review")).toContainText(
    "Similar edge levels",
  );
  await expect(
    review.getByRole("listitem").filter({ hasText: "Similar edge levels" }),
  ).toContainText("Pass");
  await expect(review.getByRole("status")).toContainText(
    "Audio · Inconclusive",
  );
  await page.getByText("Adjust sound", { exact: true }).click();
  await page.getByLabel("Mix shot").selectOption("1");
  await edit(page, "Reset sound");
  const reset = await audio(page, info.outputPath("f.mp4"));
  expect(reset(4.2, 4.8)).toBeLessThan(10);
  expect(studio.submissions).toHaveLength(2);
});

test("level and short fades survive reload and reset without changing source audio or duration", async ({
  page,
  studio,
}, info) => {
  const before = await audio(page, info.outputPath("a.mp4"));
  await page.getByRole("tab", { name: "Audio" }).click();
  await page.getByText("Adjust sound", { exact: true }).click();
  await page.getByLabel("Gain (dB)").fill("-6");
  await page.getByLabel("Short fade").selectOption("both");
  await edit(page, "Apply sound");
  const after = await audio(page, info.outputPath("b.mp4"));
  expect(after(0.25, 0.75) / before(0.25, 0.75)).toBeCloseTo(0.5, 1);
  expect(after(0, 0.012)).toBeLessThan(after(0.25, 0.75) / 3);
  expect(after(3.988, 4)).toBeLessThan(after(0.25, 0.75) / 3);
  expect(after(4.1, 4.9)).toBeLessThan(10);
  await page.reload();
  await page.getByRole("button", { name: "Review & export" }).click();
  await page.getByRole("tab", { name: "Audio" }).click();
  await page.getByText("Adjust sound", { exact: true }).click();
  await expect(page.getByLabel("Gain (dB)")).toHaveValue("-6");
  await edit(page, "Reset sound");
  const reset = await audio(page, info.outputPath("c.mp4"));
  expect(reset(0.25, 0.75)).toEqual(before(0.25, 0.75));
  expect(studio.submissions).toHaveLength(2);
});
