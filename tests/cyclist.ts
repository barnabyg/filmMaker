import { expect, type Page } from "@playwright/test";
import path from "node:path";

export const scenario =
  "Make exactly three shots. First: a five-second silent Wan opening-frame shot from approach.jpg. At dusk the cyclist in a mustard raincoat and white helmet brakes to a stop beside the green workshop door. Second: a five-second silent Wan continuation from the last frame of shot one. The rider dismounts, leaving the bicycle outside. Third: a ten-second MiniMax H3 interior using rider.jpg as Picture 1 (Character) and signal-box.jpg as Picture 2 (Setting). From inside the room we see the cyclist open the door, enter and turn toward the glowing lamp. Hear the hinge creak, rain and two footsteps. No music, captions or dialogue.";

export async function planCyclist(page: Page, url: string) {
  await page.goto(url);
  await page.getByLabel("Project name").fill("The signal box");
  await page.getByRole("button", { name: "Create project" }).click();
  for (const [name, category, details] of [
    [
      "approach.jpg",
      "Location",
      "Cyclist on the wet approach to the green door at dusk.",
    ],
    ["rider.jpg", "Character", "Mustard raincoat and white helmet."],
    [
      "signal-box.jpg",
      "Location",
      "Workshop interior, green door and warm desk lamp.",
    ],
  ]) {
    await page
      .getByLabel("Import reference")
      .setInputFiles(path.resolve("examples/cyclist", name));
    await expect(page.getByLabel("Reference name")).toHaveValue(name);
    await page.getByLabel("Reference category").selectOption(category);
    await page.getByLabel("Persistent details").fill(details);
  }
  await page.getByLabel("Scenario").fill(scenario);
  await page.getByLabel("Target runtime").fill("20");
  await page
    .getByLabel("Visual style")
    .fill(
      "Cinematic natural light, restrained camera, wet pavement and warm lamplight.",
    );
  const planned = page.waitForResponse(
    (res) => res.url().endsWith("/storyboard/plan"),
    { timeout: 210000 },
  );
  await page.getByRole("button", { name: "Plan shots" }).click();
  const response = await planned;
  if (!response.ok()) throw Error(await response.text());
  await expect(
    page.getByRole("region", { name: "Proposed changes" }),
  ).toContainText("3 shots · 20 s proposed");
  await page.getByRole("button", { name: "Apply proposal" }).click();
  for (const [index, profile, duration] of [
    [1, "wan-opening@1", "5"],
    [2, "wan-opening@1", "5"],
    [3, "h3-ref2va@1", "10"],
  ] as const) {
    await page
      .getByRole("button", { name: new RegExp(`^${index}\\.`) })
      .click();
    await page.getByLabel("Planned workflow").selectOption(profile);
    await page
      .getByLabel("Cut duration (seconds)", { exact: true })
      .fill(duration);
    // Re-bind in a known order even if the planner proposed different references.
    await page.getByLabel("Reference overrides").selectOption("inherit");
    await page.getByLabel("Reference overrides").selectOption("custom");
    if (index === 1)
      await page
        .getByLabel("Opening image input")
        .selectOption({ label: "approach.jpg" });
    if (index === 2)
      await page
        .getByRole("combobox", { name: "Transition", exact: true })
        .selectOption("continue");
    if (index === 3) {
      await page
        .getByLabel("Character input")
        .selectOption({ label: "rider.jpg" });
      await page
        .getByLabel("Setting input")
        .selectOption({ label: "signal-box.jpg" });
      const prompt = page.getByLabel("Render prompt", { exact: true });
      await prompt.fill(
        "The cyclist in <Picture 1> enters the workshop in <Picture 2>. Keep the mustard raincoat, white helmet, green door and warm lamp. " +
          (await prompt.inputValue()) +
          " Sound: door hinge creak, two footsteps and soft rain. No music or speech.",
      );
    }
  }
  await page.getByRole("button", { name: "Check storyboard" }).click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "3 shots ready",
    { timeout: 30000 },
  );
  await page.getByRole("button", { name: "Save storyboard" }).click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision",
  );
  await page.getByLabel("Export width").fill("640");
  await page.getByLabel("Export height").fill("368");
  await page.getByLabel("Export frame rate").fill("24");
  return await response.json();
}

export async function selectTake(page: Page, id: string) {
  await page.getByLabel("Review take").selectOption(id);
  await page.getByRole("button", { name: "Use this take" }).click();
}

export async function playFilm(page: Page) {
  const player = page.getByLabel("Film player");
  await expect(player).toBeVisible();
  const metadata = await player.evaluate(async (video: HTMLVideoElement) => {
    video.muted = true;
    await video.play();
    return [video.videoWidth, video.videoHeight, video.duration];
  });
  expect(metadata).toEqual([640, 368, 20]);
  await expect
    .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0.1);
  await player.evaluate((v: HTMLVideoElement) => v.pause());
}

export async function audioPeaks(page: Page) {
  return await page
    .getByLabel("Film player")
    .evaluate(async (video: HTMLVideoElement) => {
      const ctx = new AudioContext();
      try {
        const audio = await ctx.decodeAudioData(
          await (await fetch(video.currentSrc)).arrayBuffer(),
        );
        const samples = audio.getChannelData(0);
        return [
          [0, 4.9],
          [5.1, 9.9],
          [10.1, 19.9],
        ].map(([start, end]) => {
          let peak = 0;
          for (const sample of samples.subarray(
            start * audio.sampleRate,
            end * audio.sampleRate,
          ))
            peak = Math.max(peak, Math.abs(sample));
          return peak;
        });
      } finally {
        await ctx.close();
      }
    });
}
