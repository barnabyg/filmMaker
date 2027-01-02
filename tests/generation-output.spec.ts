import { expect, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

test("Generate summarises the draft and submits the shared output for the saved revision", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Night train");
    await page.getByLabel("Full H3 takes").uncheck();
    await button("Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    for (const prompt of ["A signal turns green", "The train leaves"]) {
      await button("Add shot").click();
      await page.getByLabel("Render prompt", { exact: true }).fill(prompt);
    }
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await page.setViewportSize({ width: 360, height: 740 });
    await button("Render").press("Enter");
    const summary = page.getByRole("region", { name: "Film summary" });
    await expect(summary).toContainText("Night train");
    await expect(summary).toContainText("Saved revision 1");
    await expect(summary).toContainText("2 shots · 2 s");
    await expect(summary).toContainText("512 × 288 · 16 fps");
    await expect(summary).toContainText("No new stills");
    await expect(summary).toContainText("No take reuse");
    await expect(summary).toContainText("full render cost");
    await button("Storyboard").click();
    await page
      .getByLabel("Cut duration (seconds)", { exact: true })
      .fill("0.75");
    await button("Render").click();
    await expect(summary).toContainText("Unsaved draft");
    const indicator = page.getByLabel("Storyboard save state");
    await expect(indicator).toHaveText("Unsaved changes · Save");
    await expect(indicator).toBeInViewport({ ratio: 1 });
    await expect(summary).toContainText("Saved revision 1");
    await expect(summary).toContainText("2 shots · 1.75 s");
    await page.getByText("Film format", { exact: true }).press("Enter");
    await page.keyboard.press("Tab");
    const aspect = page.getByLabel("Aspect ratio");
    await expect(aspect).toBeFocused();
    await aspect.press("ArrowDown");
    await page.keyboard.press("Tab");
    await expect(page.getByLabel("Generation quality")).toBeFocused();
    await page.keyboard.press("Tab");
    const rate = page.getByLabel("Film frame rate");
    await expect(rate).toBeFocused();
    await rate.fill("24");
    await expect(summary).toContainText("288 × 512 · 24 fps");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(360);
    await button("Review & export").click();
    await expect(aspect).toHaveValue("portrait");
    await expect(rate).toHaveValue("24");
    await rate.fill("32");
    await button("Render").click();
    await indicator.getByRole("button").press("Enter");
    await expect(indicator).toHaveText("Saved");
    await expect(summary).not.toContainText("Unsaved draft");
    await expect(summary).toContainText("Saved revision 2");
    await expect(summary).toContainText("288 × 512 · 32 fps");
    await expect(button("Render final now")).toBeEnabled();
    await button("Render final now").press("Enter");
    await button("Review & export").click();
    const cut = page.getByText(
      /Cut \d+ · storyboard revision 2 · 288 × 512 · 32 fps/,
    );
    await expect(cut).toBeVisible({ timeout: 60000 });
    await page.reload();
    await button("Render").click();
    await expect(button("Prepare another run")).toBeVisible();
    for (const [width, height] of [
      [1920, 1080],
      [1536, 760],
      [1366, 768],
    ]) {
      await page.setViewportSize({ width, height });
      for (const name of [
        "Render draft",
        "Render draft for approval",
        "Render final now",
        "Preview corrections",
      ]) {
        await expect(button(name)).toBeInViewport({ ratio: 1 });
        expect((await button(name).boundingBox())?.y).toBeLessThan(height / 3);
      }
      await expect(button("Prepare another run")).toBeInViewport({ ratio: 1 });
    }
    await page.setViewportSize({ width: 360, height: 740 });
    await button("Prepare another run").press("Enter");
    await expect(
      page.getByRole("region", { name: "Film generation" }),
    ).toBeFocused();
    await expect(button("Render final now")).toBeInViewport();
    await expect(summary).toContainText("288 × 512 · 32 fps");
    await page.getByText("Film format", { exact: true }).click();
    await rate.fill("25");
    await aspect.selectOption("square");
    await expect(summary).toContainText("384 × 384 · 25 fps");
    await button("Review & export").click();
    await expect(cut).toBeVisible();
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
