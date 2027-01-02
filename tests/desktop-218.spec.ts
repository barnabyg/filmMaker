import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

test("stage navigation keeps draft, actions and status in view", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const name = `Night train ${"A".repeat(175)}`;
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill(name);
    await button("Create project").click();
    const field = page.getByRole("textbox", { name: "Scenario", exact: true });
    await field.fill("Dawn at the platform.");
    const viewport = page.viewportSize();
    if (!viewport) throw new Error("Missing desktop viewport");
    await page.setViewportSize({ width: 2080, height: 987 });
    await expect(field).toBeFocused();
    await page.setViewportSize(viewport);
    await expect(field).toBeFocused();
    await button("Film images").press("Enter");
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button("Film images")).toBeFocused();
    await button("Create").focus();
    for (const [stage, action] of [
      ["Create", "Plan shots"],
      ["Storyboard", "Save storyboard"],
      ["Render", "Render final now"],
      ["Review & export", "Save storyboard"],
    ]) {
      await expect(button(stage)).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(button(stage)).toHaveAttribute("aria-current", "step");
      for (const control of [
        page.getByRole("heading", { name }),
        button(stage),
        button(action),
        page.getByLabel("Studio status"),
        page.getByLabel("Storyboard save state"),
      ]) {
        await expect(control).toBeInViewport({ ratio: 0.999 });
      }
      await expect(page.getByText(/Unsaved changes/)).toHaveCount(1);
      expect(
        await page.evaluate(() => [
          document.documentElement.scrollWidth,
          document.documentElement.scrollHeight,
        ]),
      ).toEqual([viewport.width, viewport.height]);
      await page.keyboard.press("ArrowRight");
    }
    await expect(button("Create")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(field).toHaveValue("Dawn at the platform.");
  } finally {
    await studio.stop();
  }
});
