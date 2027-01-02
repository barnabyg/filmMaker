import { desktopViewports } from "./desktop.ts";
import { expect, type Locator, type TestInfo } from "@playwright/test";

export async function checkJobLayout(action: Locator, info: TestInfo) {
  const page = action.page();
  for (const { width, height } of desktopViewports) {
    await page.setViewportSize({ width, height });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight),
    ).toBeLessThanOrEqual(height);
    await expect(page.getByRole("region", { name: "Film job" })).toBeInViewport(
      { ratio: 1 },
    );
    const job = page.getByRole("region", { name: "Film job" });
    await expect(action).toBeEnabled();
    for (const control of await job.getByRole("button").all()) {
      await expect(control).toBeInViewport({ ratio: 1 });
      await control.click({ trial: true });
    }
    await page.screenshot({
      path: info.outputPath(`job-${width}x${height}.png`),
    });
  }
}
