import { backend } from "../server/generator.ts";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { openStandaloneTestRender, startStudio } from "../tests/studio.ts";

test("two adjacent Wan shots show the cyclist stopping and dismounting at the station", async ({
  page,
}, info) => {
  test.setTimeout(6 * 60 * 60 * 1000);
  const image = process.env.FILMMAKER_OPENING_IMAGE;
  if (!image)
    throw Error("Set FILMMAKER_OPENING_IMAGE to the exterior cyclist image.");
  const studio = await startStudio(info.outputPath("library"), backend);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Station arrival");
    await page.getByRole("button", { name: "Create project" }).click();
    const prompts = [
      "Locked-off wide shot at dusk outside the brick railway station. The cyclist in the yellow raincoat rides the bicycle the last metre toward the green door, squeezes the brakes and comes to a full stop. The front wheel stops turning. The cyclist remains astride the stationary bicycle with one foot on the pavement.",
      "Continuous locked-off wide shot. Begin from this exact view of the stopped cyclist and stationary bicycle beside the green station door. Keeping both hands on the handlebars, the cyclist swings their right leg over the rear wheel, places both feet on the pavement, and stands beside the bicycle. Keep the bicycle stationary throughout the dismount.",
    ];
    for (const [index, prompt] of prompts.entries()) {
      await page.getByRole("button", { name: "Add shot", exact: true }).click();
      if (index === 0)
        await page.getByText("Advanced shot inputs", { exact: true }).click();
      await page.getByLabel("Planned workflow").selectOption("wan-opening@1");
      if (index === 0) {
        await page.getByRole("button", { name: "Open library" }).click();
        await page.getByLabel("Import reference").setInputFiles(image);
        await expect(page.getByLabel("Reference name")).toHaveValue(
          path.basename(image),
        );
        await page.getByRole("button", { name: "Close library" }).click();
        await page.getByLabel("Reference overrides").selectOption("custom");
        await page
          .getByLabel("Opening image input")
          .selectOption({ label: path.basename(image) });
      } else {
        await page
          .getByRole("combobox", { name: "Transition", exact: true })
          .selectOption("continue");
      }
      await page.getByLabel("Render prompt", { exact: true }).fill(prompt);
      await page
        .getByLabel("Cut duration (seconds)", { exact: true })
        .fill("5");
    }
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await page.getByText("Export settings", { exact: true }).click();
    await page.getByLabel("Export width").fill("640");
    await page.getByLabel("Export height").fill("368");
    await page.getByRole("button", { name: "Generate film" }).click();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const player = page.getByLabel("Film player");
    await expect(player.or(page.getByRole("alert").first())).toBeVisible({
      timeout: 5 * 60 * 60 * 1000,
    });
    if (await page.getByRole("alert").count())
      throw Error(await page.getByRole("alert").first().innerText());
    await openStandaloneTestRender(page);
    await expect(page.getByText(/Source frame 79 of take/)).toBeVisible();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const duration = await player.evaluate(async (el: HTMLVideoElement) => {
      el.muted = true;
      await el.play();
      return el.duration;
    });
    expect(duration).toBeCloseTo(10, 2);
    await expect
      .poll(() => player.evaluate((el: HTMLVideoElement) => el.currentTime))
      .toBeGreaterThan(0);
  } finally {
    await studio.stop();
  }
});
