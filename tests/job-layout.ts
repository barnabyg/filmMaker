import { expect, type Locator, type TestInfo } from "@playwright/test";

export async function checkJobLayout(action: Locator, info: TestInfo) {
  const page = action.page();
  for (const [width, height] of [
    [390, 844],
    [683, 384],
    [1920, 1080],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    if (width >= 960) {
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight),
      ).toBeLessThanOrEqual(height);
      await expect(
        page.getByRole("region", { name: "Film job" }),
      ).toBeInViewport({ ratio: 1 });
    } else await action.scrollIntoViewIfNeeded();
    await expect(action).toBeInViewport({ ratio: 1 });
    await action.click({ trial: true });
    await page.screenshot({ path: info.outputPath(`job-${width}.png`) });
  }
}
