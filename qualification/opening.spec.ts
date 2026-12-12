import { test, expect } from "@playwright/test";
import { startStudio } from "../tests/studio.ts";
import { basename } from "node:path";
test("Wan renders a playable five-second take from an imported opening frame", async ({
  page,
}, info) => {
  test.setTimeout(3 * 60 * 60 * 1000);
  const image = process.env.FILMMAKER_OPENING_IMAGE;
  if (!image)
    throw Error("Set FILMMAKER_OPENING_IMAGE to the opening PNG or JPEG.");
  const studio = await startStudio(
    info.outputPath("library"),
    process.env.COMFYUI_URL ?? "http://127.0.0.1:8188",
  );
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Cyclist opening qualification");
    await page.getByRole("button", { name: "Create project" }).click();
    await page
      .getByLabel("Workflow", { exact: true })
      .selectOption("wan-opening@1");
    await page.getByLabel("Import opening image").setInputFiles(image);
    await expect(
      page.getByRole("img", { name: "Selected opening frame" }),
    ).toBeVisible();
    await page
      .getByLabel("Motion prompt")
      .fill(
        "The cyclist in the yellow raincoat pedals slowly to the green door, brakes, and steadies the bicycle. Static wide shot at dusk.",
      );
    await page.getByLabel("Seed", { exact: true }).fill("3417");
    await page.getByRole("button", { name: "Render shot" }).click();
    const player = page.getByLabel("Take player");
    await expect(player.or(page.getByRole("alert"))).toBeVisible({
      timeout: 2 * 60 * 60 * 1000,
    });
    if (await page.getByRole("alert").count())
      throw Error(await page.getByRole("alert").innerText());
    await expect(
      page.getByText(basename(image), { exact: true }).first(),
    ).toBeAttached();
    const metadata = await player.evaluate(async (el: HTMLVideoElement) => {
      el.muted = true;
      await el.play();
      return {
        width: el.videoWidth,
        height: el.videoHeight,
        duration: el.duration,
      };
    });
    expect(metadata.width).toBe(640);
    expect(metadata.height).toBe(368);
    expect(metadata.duration).toBeCloseTo(81 / 16, 2);
    await expect
      .poll(() => player.evaluate((el: HTMLVideoElement) => el.currentTime))
      .toBeGreaterThan(0);
    console.log("Qualified opening take", metadata);
  } finally {
    await studio.stop();
  }
});
