import { backend } from "../server/generator.ts";
import { test, expect } from "@playwright/test";
import { openStandaloneTestRender, startStudio } from "../tests/studio.ts";
test("the installed GPU renders a text-only take that plays in the browser", async ({
  page,
}, info) => {
  test.setTimeout(3 * 60 * 60 * 1000);
  const studio = await startStudio(info.outputPath("library"), backend);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Text-only qualification");
    await page.getByRole("button", { name: "Create project" }).click();
    await openStandaloneTestRender(page);
    await page
      .getByLabel("Workflow", { exact: true })
      .selectOption("wan-text@1");
    await page
      .getByLabel("Shot prompt")
      .fill(
        "A yellow bicycle stands beside a red brick signal box at dusk. A leaf drifts past the camera.",
      );
    await page.getByLabel("Seed", { exact: true }).fill("3417");
    await page.getByRole("button", { name: "Render test take" }).click();
    const player = page.getByLabel("Take player");
    await expect(player.or(page.getByRole("alert"))).toBeVisible({
      timeout: 2 * 60 * 60 * 1000,
    });
    if (await page.getByRole("alert").count())
      throw Error(await page.getByRole("alert").innerText());
    await player.evaluate(async (el: HTMLVideoElement) => {
      el.muted = true;
      await el.play();
    });
    const metadata = await player.evaluate((el: HTMLVideoElement) => ({
      width: el.videoWidth,
      height: el.videoHeight,
      duration: el.duration,
    }));
    console.log(metadata);
    expect(metadata.width).toBe(480);
    expect(metadata.height).toBe(320);
    expect(metadata.duration).toBeCloseTo(17 / 16, 2);
    await expect
      .poll(() => player.evaluate((el: HTMLVideoElement) => el.currentTime))
      .toBeGreaterThan(0);
  } finally {
    await studio.stop();
  }
});
