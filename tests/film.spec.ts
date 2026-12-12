import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

test("a film completes while the browser is closed and plays its frozen shots in order with sound in place", async ({
  browser,
}, info) => {
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Rain and thunder");
    await page.getByRole("button", { name: "Create project" }).click();
    for (const prompt of ["Silent red light", "Blue bell rings"]) {
      await page.getByRole("button", { name: "Add shot", exact: true }).click();
      await page
        .getByRole("textbox", { name: "Render prompt", exact: true })
        .last()
        .fill(prompt);
      await page
        .getByLabel("Cut duration (seconds)", { exact: true })
        .last()
        .fill("1");
    }
    await page.getByRole("button", { name: "Save storyboard" }).click();
    await page.getByRole("button", { name: "Generate film" }).click();
    await expect(
      page.getByText("Rendering film", { exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Move up" }).click();
    await page.getByRole("button", { name: "Save storyboard" }).click();
    await expect(page.getByText("Saved revision 2")).toBeVisible();
    const projectUrl = page.url();
    await context.close();
    generator.release();
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(2);
    const reopened = await browser.newPage();
    try {
      await reopened.goto(projectUrl);
      const player = reopened.getByLabel("Film player");
      await expect(player).toBeVisible({ timeout: 60000 });
      await expect
        .poll(() => player.evaluate((el: HTMLVideoElement) => el.videoWidth))
        .toBe(480);
      const src = await player.getAttribute("src");
      if (!src) throw Error("Film player has no source");
      const bytes = await (
        await reopened.request.get(new URL(src, projectUrl).href)
      ).body();
      const film = info.outputPath("film.mp4");
      await writeFile(film, bytes);
      const probe = JSON.parse(
        execFileSync(
          "ffprobe",
          ["-v", "error", "-show_streams", "-of", "json", film],
          { encoding: "utf8", timeout: 60000 },
        ),
      );
      expect(
        probe.streams.find(
          (s: { codec_type: string }) => s.codec_type === "video",
        ),
      ).toMatchObject({
        width: 480,
        height: 320,
        r_frame_rate: "16/1",
        nb_frames: "32",
      });
      const frames = execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-i",
          film,
          "-vf",
          "crop=8:8,scale=1:1",
          "-pix_fmt",
          "rgb24",
          "-f",
          "rawvideo",
          "pipe:1",
        ],
        { timeout: 60000 },
      );
      for (let i = 0; i < 32; i++) {
        expect(frames[i * 3 + (i < 16 ? 0 : 2)]).toBeGreaterThan(200);
        expect(frames[i * 3 + (i < 16 ? 2 : 0)]).toBeLessThan(40);
      }
      const pcm = execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-i",
          film,
          "-map",
          "0:a:0",
          "-ac",
          "1",
          "-ar",
          "16000",
          "-f",
          "s16le",
          "pipe:1",
        ],
        { timeout: 60000 },
      );
      function peak(start: number, end: number) {
        let max = 0;
        for (let sample = start; sample < end; sample++)
          max = Math.max(max, Math.abs(pcm.readInt16LE(sample * 2)));
        return max;
      }
      expect(peak(500, 15500)).toBeLessThan(20);
      expect(peak(16500, 31500)).toBeGreaterThan(1000);
    } finally {
      await reopened.close();
    }
  } finally {
    generator.release();
    await context.close();
    await studio.stop();
    await generator.stop();
  }
});

test("a failed replacement leaves the last verified film playable", async ({
  page,
}, info) => {
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Revisions");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    const prompt = page.getByRole("textbox", {
      name: "Render prompt",
      exact: true,
    });
    await prompt.fill("Silent red light");
    await page.getByRole("button", { name: "Save storyboard" }).click();
    await page.getByLabel("Export width").fill("320");
    await page.getByLabel("Export frame rate").fill("24");
    await page.getByRole("button", { name: "Generate film" }).click();
    const player = page.getByLabel("Film player");
    await expect(player).toBeVisible({ timeout: 60000 });
    const original = await player.getAttribute("src");
    if (!original) throw Error("Missing playable film");
    const mediaUrl = new URL(original, page.url()).href;
    const before = await (await page.request.get(mediaUrl)).body();
    await prompt.fill("Short fragment");
    await page.getByRole("button", { name: "Save storyboard" }).click();
    await page.getByRole("button", { name: "Generate film" }).click();
    await expect(
      page.getByText("Film failed · Shot 1 is shorter than its cut duration."),
    ).toBeVisible({ timeout: 60000 });
    await page.reload();
    await expect(player).toHaveAttribute("src", original);
    await expect
      .poll(() => player.evaluate((e: HTMLVideoElement) => e.videoWidth))
      .toBe(320);
    expect(await (await page.request.get(mediaUrl)).body()).toEqual(before);
    expect(generator.submissions).toHaveLength(2);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
