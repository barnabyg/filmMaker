import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

test("browse, inspect and edit film images side by side", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("project"));
  try {
    await page.goto(studio.url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Project name").fill("Rider");
    await button("Create project").click();
    const trigger = button("Film images");
    await expect(trigger).toBeEnabled();
    await trigger.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Film images" });
    const picker = dialog.getByLabel("Import reference");
    const names = ["approach.jpg", "rider.jpg", "signal-box.jpg"];
    await picker.setInputFiles(names.map((name) => `examples/cyclist/${name}`));
    await expect(button(names[2])).toBeVisible();
    await button(names[1]).press("Enter");
    const preview = dialog.getByRole("img", { name: "rider.jpg" });
    const name = dialog.getByLabel("Reference name");
    const category = dialog.getByLabel("Reference category");
    const details = dialog.getByLabel("Persistent details");
    for (const control of [
      ...names.map(button),
      preview,
      name,
      category,
      details,
      picker,
      button("Close images"),
    ]) {
      await expect(control).toBeInViewport({ ratio: 0.999 });
    }
    const frame = await preview.boundingBox();
    const viewport = page.viewportSize();
    if (!frame || !viewport) throw Error("Missing preview or viewport");
    expect(frame.width).toBeGreaterThan(viewport.width * 0.32);
    expect(frame.height).toBeGreaterThan(viewport.height * 0.5);
    expect((await button(names[2]).boundingBox())?.x).toBeLessThan(frame.x);
    expect((await name.boundingBox())?.x).toBeGreaterThan(
      frame.x + frame.width - 1,
    );
    await name.fill("Cyclist");
    await page.keyboard.press("Tab");
    await expect(category).toBeFocused();
    await category.selectOption("Prop");
    await page.keyboard.press("Tab");
    await expect(details).toBeFocused();
    await details.fill("Yellow coat");
    expect(
      await dialog.evaluate((d) => d.scrollHeight - d.clientHeight),
    ).toBeLessThanOrEqual(1);
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await page.reload();
    await expect(trigger).toBeEnabled();
    await trigger.press("Enter");
    await button("Cyclist").press("Enter");
    await expect(category).toHaveValue("Prop");
    await expect(details).toHaveValue("Yellow coat");
    await page.keyboard.press("Escape");
    await button("Storyboard").click();
    await button("Add first shot").click();
    await trigger.click();
    await button("Cyclist").press("Enter");
    await button("Use as setting").press("Enter");
    await expect(trigger).toBeFocused();
    await trigger.press("Enter");
    await expect(button("Cyclist")).toContainText("Used in shots 1");
    await expect(button("Remove film image")).toBeDisabled();
    await expect(button("Replace image everywhere")).toBeEnabled();
    await expect(details).toBeInViewport({ ratio: 0.999 });
  } finally {
    await studio.stop();
  }
});

test("reopening a long gallery preserves the browsing position", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("project"));
  try {
    await page.goto(studio.url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Project name").fill("Photo shoot");
    await button("Create project").click();
    await button("Film images").click();
    const buffer = await readFile("examples/cyclist/rider.jpg");
    await page.getByLabel("Import reference").setInputFiles(
      Array.from({ length: 24 }, (_, index) => ({
        name: `Photo ${index}.jpg`,
        mimeType: "image/jpeg",
        buffer,
      })),
    );
    const last = button("Photo 23.jpg");
    await expect(last).toBeVisible();
    await last.focus();
    await page.keyboard.press("Enter");
    await expect(last).toBeInViewport({ ratio: 0.999 });
    const position = () => last.evaluate((el) => el.getBoundingClientRect().y);
    const location = await position();
    await page.getByLabel("Persistent details").fill("Last photo");
    await button("Close images").click();
    await button("Film images").click();
    await expect(last).toHaveAttribute("aria-pressed", "true");
    expect(Math.abs((await position()) - location)).toBeLessThan(1);
  } finally {
    await studio.stop();
  }
});
