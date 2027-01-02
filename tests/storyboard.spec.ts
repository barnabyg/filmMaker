import { desktopViewports } from "./desktop.ts";
import { longPrompt } from "./long-prompt.ts";
import { test, expect } from "@playwright/test";
import { startStudio } from "./studio.ts";

test("a filmmaker can save a manual storyboard and revise its order after reopening", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Night shift");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Storyboard" })).toBeVisible(
      { timeout: 3000 },
    );
    await page.getByRole("button", { name: "Add shot" }).click();
    const inspector = page.getByRole("complementary", {
      name: "Storyboard inspector",
    });
    const title = inspector.getByRole("heading", { name: /^Shot \d/ });
    await expect(title).toHaveText("Shot 1 · Untitled shot");
    await page.getByLabel("Render prompt").fill(longPrompt);
    await expect(title).toHaveAccessibleName(`Shot 1 · ${longPrompt}`);
    await page.getByRole("button", { name: "Add shot" }).click();
    await page.getByLabel("Render prompt").fill("Courtyard lights");
    await page.getByRole("button", { name: "Move up" }).click();
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page
      .getByLabel("Action", { exact: true })
      .fill("Lights flicker".repeat(30));
    await page.getByLabel("Scene name").fill("Courtyard".repeat(10));
    await expect(title).toHaveAccessibleName(
      `Shot 1 · ${"Courtyard".repeat(10)} · ${"Lights flicker".repeat(30)}`,
    );
    for (const { width, height } of desktopViewports) {
      await page.setViewportSize({ width, height });
      await page
        .getByRole("button", {
          name: `1. ${"Courtyard".repeat(10)} · ${"Lights flicker".repeat(30)}`,
        })
        .click();
      await expect(page.getByLabel("Render prompt")).toHaveValue(
        "Courtyard lights",
      );
      await expect(title).toBeInViewport({ ratio: 0.999 });
      expect(
        await title.evaluate(
          (el) =>
            el.getBoundingClientRect().height /
            parseFloat(getComputedStyle(el).lineHeight),
        ),
      ).toBeLessThanOrEqual(2.01);
      await page
        .getByRole("button", { name: /^2\. subject_definitions:/ })
        .press("Enter");
      await expect(page.getByLabel("Render prompt")).toHaveValue(longPrompt);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    await page.getByLabel("Include shot 1 in batch", { exact: true }).check();
    await expect(title).toHaveAccessibleName(`Shot 2 · ${longPrompt}`);
    await page.getByLabel("Include shot 2 in batch", { exact: true }).check();
    await page
      .getByRole("button", { name: "Lock selected shots", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: /^2\. subject_definitions:.*locked/ }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Storyboard status" }),
    ).toHaveText(/Saved revision 1/);
    await page.reload();
    await expect(
      page.getByRole("button", { name: /^1\. Courtyard/ }),
    ).toBeVisible();
    await expect(page.getByLabel("Render prompt")).toBeDisabled();
    await page.getByRole("button", { name: "Unlock shot" }).click();
    await expect(page.getByLabel("Render prompt")).toBeEditable();
  } finally {
    await studio.stop();
  }
});
