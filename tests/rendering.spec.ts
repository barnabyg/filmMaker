import { test, expect } from "@playwright/test";
import { startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";

test("follow the submitted queue and play a finished shot while the next renders", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("generator"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(studio.url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Project name").fill("Night train");
    await button("Create project").click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await button("Generate").click();
    await button("Go to storyboard").click();
    for (const prompt of ["Platform", "Arrival", "Departure"]) {
      await button("Add shot").click();
      await page.getByLabel("Render prompt", { exact: true }).fill(prompt);
    }
    await button("Save storyboard").click();
    generator.faults.holdSecond = true;
    await button("Continue to generation").click();
    await button("Generate film").click();
    const monitor = page.getByRole("region", { name: "Rendering monitor" });
    await expect(monitor.getByText("33%")).toBeVisible({ timeout: 30000 });
    await expect(monitor.getByText(/Estimated remaining/)).toBeVisible();
    await expect(monitor.getByText("Queued")).toBeVisible();
    const video = monitor.getByLabel("Rendered shot 1");
    await expect(video).toHaveJSProperty("readyState", 4, { timeout: 15000 });
    await expect(
      page.getByRole("progressbar", { name: "Shots completed" }),
    ).toHaveJSProperty("value", 1);
    await expect(monitor.getByText("Step 3 of 8 · 38%")).toBeVisible();
    await expect(monitor.getByText(/Sampling/)).toBeVisible();
    await page.clock.setFixedTime(Date.now() + 90000);
    await expect(monitor.getByText(/No generator response/)).toBeVisible();
    await page.clock.setFixedTime(Date.now());
    await monitor.getByRole("button", { name: /1\. Platform/ }).click();
    await button("Storyboard").click();
    await expect(
      page.getByRole("button", { name: /1\. Platform/ }).locator("video"),
    ).toBeVisible();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Edited later");
    await button("Continue to generation").press("Enter");
    await expect(monitor).toBeFocused();
    await expect(page.getByLabel("Film job")).toContainText(
      "Unsaved edits excluded",
    );
    await expect(button("Follow latest")).toBeVisible();
    await expect(
      monitor.getByText("3. Departure", { exact: true }),
    ).toBeVisible();
    for (const [width, height] of [
      [1366, 768],
      [1920, 1080],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      if (width > 960) {
        expect(
          await page.evaluate(() => document.documentElement.scrollHeight),
        ).toBe(height);
        await expect(video).toBeInViewport({ ratio: 1 });
      }
    }
    await button("Pause after active shot").click();
    await expect(monitor.getByText(/Estimated remaining/)).toBeHidden();
    generator.release();
    await expect(button("Resume film")).toBeVisible({ timeout: 30000 });
    await expect(monitor.getByText("66%")).toBeVisible();
    await expect(video).toBeVisible();
    await button("Resume film").click();
    await expect(monitor.getByText("100%")).toBeVisible({ timeout: 30000 });
    await expect(button("Review cut")).toBeVisible({ timeout: 30000 });
    await expect(video).toBeVisible();
    await button("Follow latest").click();
    await expect(monitor.getByLabel("Rendered shot 3")).toBeVisible();
    await button("Review cut").click();
    await expect(page.getByLabel("Film player")).toBeVisible();
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});
