import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

test("create beside recent films and resume the saved storyboard by keyboard", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.goto(studio.url);
    const recent = page.getByRole("region", { name: "Recent films" });
    await expect(recent).toContainText("No films yet");
    const name = `${"Night".repeat(38)} East`;
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Project name").fill(name);
    await button("Create project").press("Enter");
    await button("Film images").click();
    await page
      .getByLabel("Import reference")
      .setInputFiles("examples/cyclist/rider.jpg");
    await expect(button("rider.jpg")).toBeVisible();
    await button("Close images").click();
    await button("Build storyboard manually").click();
    await button("Add first shot").click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Cross the ridge");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill(`${"Night".repeat(38)} West`);
    await button("Create project").click();
    await expect(button("Create")).toHaveAttribute("aria-current", "step");
    await page.goto(studio.url);
    await page.reload();
    const resume = recent.getByRole("link", {
      name: `Resume ${name}`,
      exact: true,
    });
    await expect(recent).toContainText("Storyboard · Revision 1");
    await expect(recent).toContainText("Create · Revision 0");
    await expect(recent).toContainText("No preview");
    const image = recent.getByRole("img", { name: `Still from ${name}` });
    await expect
      .poll(() => image.evaluate((e) => (e as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    const create = button("Create project");
    for (const control of [create, resume, image])
      await expect(control).toBeInViewport({ ratio: 0.999 });
    const left = await create.boundingBox(),
      right = await recent.boundingBox();
    if (!left || !right) throw Error("Dashboard missing");
    expect(left.x + left.width).toBeLessThan(right.x);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(1);
    const menu = button(`Project menu ${name}`);
    const remove = button(`Delete project ${name}`);
    await expect(remove).toBeHidden();
    await resume.focus();
    await page.keyboard.press("Tab");
    await expect(menu).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(remove).toBeFocused();
    await expect(remove).toBeInViewport({ ratio: 0.999 });
    await page.keyboard.press("Escape");
    await expect(menu).toBeFocused();
    await expect(remove).toBeHidden();
    await menu.press("Enter");
    page.once("dialog", (d) => d.dismiss());
    await remove.press("Enter");
    await expect(menu).toBeFocused();
    await expect(resume).toBeVisible();
    await resume.press("Enter");
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await expect(button("Storyboard")).toHaveAttribute("aria-current", "step");
  } finally {
    await studio.stop();
  }
});
