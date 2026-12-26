import { execFileSync } from "node:child_process";
import { type Page, expect, test as base } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";
import { footage } from "./footage.ts";

const test = base.extend<{
  studio: Awaited<ReturnType<typeof startGenerator>>;
}>({
  studio: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("backend"));
    generator.release();
    const app = await startStudio(info.outputPath("library"), generator.url);
    try {
      generator.outputOverrides.set(1, footage("blue", 4, true));
      await page.goto(app.url);
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await page.getByLabel("Project name").fill("Harbour");
      await button("Create project").click();
      await page.getByLabel("Project workflow").selectOption("wan-text@1");
      for (const prompt of ["Rain on a stone pier", "A boat rocks"]) {
        await button("Add shot").click();
        await page.getByLabel("Render prompt", { exact: true }).fill(prompt);
      }
      await button("Save storyboard").click();
      await button("Generate").click();
      await button("Draft only").click();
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
    .toBeCloseTo(2, 2);
}

test("carry adjacent unused ambience into an otherwise empty shot and restore the silent cut", async ({
  page,
  studio,
}, info) => {
  const before = await audio(page, info.outputPath("d.mp4"));
  expect(before(1.2, 1.8)).toBeLessThan(10);
  await page.getByRole("button", { name: "Check audio" }).click();
  await expect(page.getByLabel("Audio review")).toContainText("Level jump");
  await page.getByText("Adjust sound", { exact: true }).click();
  await page.getByLabel("Mix shot").selectOption("1");
  await page.getByLabel("Continue ambience from shot 1").check();
  await edit(page, "Apply sound");
  const after = await audio(page, info.outputPath("e.mp4"));
  expect(after(1.2, 1.8)).toBeGreaterThan(1000);
  expect(after(0.98, 1.02)).toBeGreaterThan(1000);
  await page.getByRole("button", { name: "Check audio" }).click();
  await expect(page.getByLabel("Audio review")).toContainText(
    "Similar edge levels",
  );
  await page.getByText("Adjust sound", { exact: true }).click();
  await page.getByLabel("Mix shot").selectOption("1");
  await edit(page, "Reset sound");
  const reset = await audio(page, info.outputPath("f.mp4"));
  expect(reset(1.2, 1.8)).toBeLessThan(10);
  expect(studio.submissions).toHaveLength(2);
});

test("level and short fades survive reload and reset without changing source audio or duration", async ({
  page,
  studio,
}, info) => {
  const before = await audio(page, info.outputPath("a.mp4"));
  await page.getByText("Adjust sound", { exact: true }).click();
  await page.getByLabel("Gain (dB)").fill("-6");
  await page.getByLabel("Short fade").selectOption("both");
  await edit(page, "Apply sound");
  const after = await audio(page, info.outputPath("b.mp4"));
  expect(after(0.25, 0.75) / before(0.25, 0.75)).toBeCloseTo(0.5, 1);
  expect(after(0, 0.012)).toBeLessThan(after(0.25, 0.75) / 3);
  expect(after(0.988, 1)).toBeLessThan(after(0.25, 0.75) / 3);
  expect(after(1.1, 1.9)).toBeLessThan(10);
  await page.reload();
  await page.getByRole("button", { name: "Review & export" }).click();
  await page.getByText("Adjust sound", { exact: true }).click();
  await expect(page.getByLabel("Gain (dB)")).toHaveValue("-6");
  await edit(page, "Reset sound");
  const reset = await audio(page, info.outputPath("c.mp4"));
  expect(reset(0.25, 0.75)).toEqual(before(0.25, 0.75));
  expect(studio.submissions).toHaveLength(2);
});
