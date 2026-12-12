import { backend } from "../server/generator.ts";
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { openStandaloneTestRender, startStudio } from "../tests/studio.ts";
const prompt =
  "subject_definitions:\n<Subject 1> is the cyclist in <Picture 1>. Keep the rider's clothing, posture and appearance consistent.\n<Subject 2> is the interior in <Picture 2>. Preserve the green door, the old workshop and the glowing lamp.\nsummary: [reference generation] Cut inside the workshop as the cyclist pushes open the green door, steps out of the rain and notices the lamp.\nretention_analysis:\n<Subject 1> (appears in [Shot 1]): fully_preserved - retain the cyclist's features and clothing from <Picture 1>.\n<Subject 2> (appears in [Shot 1]): fully_preserved - preserve the room layout, green doorway and light from the lamp in <Picture 2>.\ndetailed_description:\nCinematic live action in a muted palette of wet green, brown wood and warm lamplight. [Shot 1] Cut to a medium wide view from inside <Subject 2>, looking across the workshop toward the closed green door. A push from outside swings the door inward slowly, letting in the cool blue light of the rain. <Subject 1> steps into the doorway in the same rain-wet clothes as in <Picture 1>. Hold the shot while the cyclist pauses, turns toward the lit lamp, and looks at it. Follow the cyclist's gaze with a subtle pan from left to right. The lamp glows steadily. No visible text.\noverall_soundscape: A clear, sustained wooden door creak with a distinct hinge squeak, pattering rain audible behind the cyclist, two soft footfalls on the workshop floor, and quiet room ambience. No speech.\nnon_diegetic_music: None.";
test("H3 returns the cyclist and workshop take with generated sound", async ({
  page,
}, info) => {
  test.setTimeout(90 * 60 * 1000);
  const cyclist = process.env.FILMMAKER_CHARACTER_IMAGE,
    setting = process.env.FILMMAKER_SETTING_IMAGE;
  if (!cyclist || !setting)
    throw Error(
      "Set FILMMAKER_CHARACTER_IMAGE and FILMMAKER_SETTING_IMAGE to the cyclist and workshop PNGs.",
    );
  const studio = await startStudio(info.outputPath("library"), backend);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Green door qualification");
    await page.getByRole("button", { name: "Create project" }).click();
    await openStandaloneTestRender(page);
    await page
      .getByLabel("Workflow", { exact: true })
      .selectOption("h3-ref2va@1");
    for (const [role, path] of [
      ["character", cyclist],
      ["setting", setting],
    ]) {
      await page.getByLabel(`Import ${role} image`).setInputFiles({
        name: "reference.png",
        mimeType: "image/png",
        buffer: await readFile(path),
      });
      await expect(
        page.getByRole("img", { name: `Selected ${role} image` }),
      ).toBeVisible();
    }
    await page
      .getByRole("textbox", { name: "Shot prompt", exact: true })
      .fill(prompt);
    await page.getByLabel("Seed", { exact: true }).fill("20261212");
    await page.getByRole("button", { name: "Render test take" }).click();
    const player = page.getByLabel("Take player");
    await expect(player.or(page.getByRole("alert"))).toBeVisible({
      timeout: 75 * 60 * 1000,
    });
    if (await page.getByRole("alert").count())
      throw Error(await page.getByRole("alert").innerText());
    await expect(page.getByText(/video \+ audio/)).toBeVisible();
    const metadata = await player.evaluate(async (el: HTMLVideoElement) => {
      el.muted = true;
      await el.play();
      return {
        width: el.videoWidth,
        height: el.videoHeight,
        duration: el.duration,
      };
    });
    expect(metadata).toEqual({ width: 640, height: 352, duration: 10.125 });
    await expect
      .poll(() => player.evaluate((el: HTMLVideoElement) => el.currentTime))
      .toBeGreaterThan(0);
    const media = await player.getAttribute("src");
    if (!media) throw Error("Missing recovered media");
    const levels = await page.evaluate(async (src) => {
      const ctx = new AudioContext();
      try {
        const track = await ctx.decodeAudioData(
          await (await fetch(src)).arrayBuffer(),
        );
        let peak = 0;
        for (const sample of track.getChannelData(0))
          peak = Math.max(peak, Math.abs(sample));
        return {
          channels: track.numberOfChannels,
          peakDb: 20 * Math.log10(peak),
        };
      } finally {
        await ctx.close();
      }
    }, media);
    expect(levels.channels).toBe(2);
    expect(levels.peakDb).toBeGreaterThan(-50);
    console.log("Qualified H3 take", media, metadata, levels);
  } finally {
    await studio.stop();
  }
});
