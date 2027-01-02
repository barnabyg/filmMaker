import { desktop, desktopViewports } from "./desktop.ts";
import { longPrompt } from "./long-prompt.ts";
import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { footage } from "./footage.ts";
import { startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";

test("follow the submitted queue and play a finished shot while the next renders", async ({
  browser,
}, info) => {
  // Allow 60 s for studio startup, 195 s of render waits and time for UI and teardown.
  test.setTimeout(360000);
  const results = await Promise.allSettled(
    (["short", "long"] as const).map(async (run) => {
      const page = await browser.newPage({ viewport: desktop });
      try {
        return await renderQueue(page, info, run);
      } finally {
        await page.close();
      }
    }),
  );
  const [short, long] = results.map((result) => {
    if (result.status === "rejected") throw result.reason;
    return result.value;
  });
  expect(long).toEqual(short);
});

async function renderQueue(page: Page, info: TestInfo, run: "short" | "long") {
  const [first, second] =
    run === "short" ? ["Platform", "Arrival"] : [longPrompt, longPrompt];
  const generator = await startGenerator(info.outputPath(run, "generator"));
  const studio = await startStudio(
    info.outputPath(run, "library"),
    generator.url,
  );
  try {
    await page.goto(studio.url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Project name").fill("Night train");
    await button("Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await button("Render").click();
    await button("Go to storyboard").click();
    for (const prompt of [first, second, "Departure"]) {
      await button("Add shot").click();
      await page.getByLabel("Render prompt", { exact: true }).fill(prompt);
    }
    await button("Save storyboard").click();
    generator.wanByLength.set(81, footage("red", 81 / 16, false));
    generator.faults.holdFirst = true;
    generator.faults.holdSecond = true;
    await button("Continue to render").click();
    await expect(
      page.getByLabel("Film generation", { exact: true }),
    ).toBeFocused();
    await button("Render final now").click();
    const monitor = page.getByRole("region", { name: "Rendering monitor" });
    const preview = monitor.getByRole("region", { name: "Shot preview" });
    async function measure() {
      const bounds = [];
      for (const { width, height } of desktopViewports) {
        await page.setViewportSize({ width, height });
        // The queue resizer restores its display-specific width after resize.
        await expect
          .poll(async () => {
            const frame = await preview.boundingBox();
            return frame ? frame.width / width : 0;
          })
          .toBeCloseTo(0.58, 1);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
        bounds.push(
          await preview.boundingBox(),
          await button("Pause after active shot").boundingBox(),
        );
      }
      return bounds;
    }
    const view = button("View prompt for shot 1");
    await expect(view).toBeVisible({ timeout: 30000 });
    const before = await measure();
    await view.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Job details" });
    const inspected = dialog.getByText("Prompt for shot 1", { exact: true });
    await expect(inspected).toBeFocused();
    const submitted = dialog
      .getByRole("listitem")
      .first()
      .getByText(first, { exact: true });
    await expect(submitted).toBeVisible();
    for (const { width, height } of desktopViewports) {
      await page.setViewportSize({ width, height });
      for (const area of [dialog, submitted]) {
        expect(
          await area.evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true);
      }
    }
    generator.releaseFirst();
    await expect(dialog.getByRole("listitem").nth(1)).toContainText(
      "Rendering",
      { timeout: 30000 },
    );
    await expect(inspected).toBeFocused();
    await expect(submitted).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button("Job details")).toBeFocused();
    await expect(
      page.getByRole("region", { name: "Film job" }).getByText("33%"),
    ).toBeVisible({ timeout: 30000 });
    await expect(monitor.getByText(/Estimated remaining/)).toBeVisible();
    await expect(monitor.getByText("Queued")).toBeVisible();
    const video = monitor.getByLabel("Rendered shot 1");
    await expect(video).toHaveJSProperty("readyState", 4, { timeout: 15000 });
    await expect(
      page.getByRole("progressbar", { name: "Shots completed" }),
    ).toHaveJSProperty("value", 1);
    await expect(monitor.getByText("Step 3 of 8 · 38%")).toBeVisible();
    await expect(monitor.getByText(/Sampling/)).toBeVisible();
    const during = await measure();
    if (run === "short") return { before, during };
    await page.clock.setFixedTime(Date.now() + 90000);
    await expect(monitor.getByText(/No generator response/)).toBeVisible();
    await page.clock.setFixedTime(Date.now());
    await monitor
      .getByRole("button", { name: /^1\. subject_definitions:/ })
      .click();
    await video.evaluate((element: HTMLVideoElement) => element.play());
    await expect
      .poll(() =>
        video.evaluate((element: HTMLVideoElement) => element.currentTime),
      )
      .toBeGreaterThan(0);
    await button("Storyboard").click();
    await expect(
      page
        .getByRole("button", { name: /^1\. subject_definitions:/ })
        .locator("video"),
    ).toBeVisible();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Edited later");
    await button("Render").press("Enter");
    await expect(page.getByLabel("Film job")).toContainText(
      "Unsaved edits excluded",
    );
    await button("Job details").click();
    await inspected.press("Enter");
    await expect(submitted).toBeVisible();
    await button("Close job details").click();
    await expect(button("Follow latest")).toBeVisible();
    await expect(
      monitor.getByText("3. Departure", { exact: true }),
    ).toBeVisible();
    for (const { width, height } of desktopViewports) {
      await page.setViewportSize({ width, height });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight),
      ).toBe(height);
      await expect(video).toBeInViewport({ ratio: 1 });
    }
    await button("Pause after active shot").click();
    await expect(monitor.getByText(/Estimated remaining/)).toBeHidden();
    generator.release();
    await expect(button("Resume film")).toBeVisible({ timeout: 30000 });
    await expect(
      page.getByRole("region", { name: "Film job" }).getByText("66%"),
    ).toBeVisible();
    await expect(video).toBeVisible();
    await button("Resume film").click();
    await expect(
      page.getByRole("region", { name: "Film job" }).getByText("100%"),
    ).toBeVisible({ timeout: 30000 });
    await expect(button("Review cut")).toBeVisible({ timeout: 30000 });
    await expect(video).toBeVisible();
    await button("Show full cut").click();
    await expect(monitor.getByLabel("Full cut player")).toHaveAttribute(
      "src",
      /\/media$/,
    );
    await button("Review cut").click();
    await expect(page.getByLabel("Film player")).toBeVisible();
    return { before, during };
  } finally {
    generator.releaseFirst();
    generator.release();
    await studio.stop();
    await generator.stop();
  }
}
