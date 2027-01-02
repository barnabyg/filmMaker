import { expect } from "@playwright/test";
import { shot, test } from "./plan-fixture.ts";

test("Shot shortcuts keep identity and timing visible while editing dialogue", async ({
  page,
  propose,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await propose([shot("Arrive", "wan-text@1"), shot("Depart", "wan-text@1")]);
  await button("Use this plan").press("Enter");
  await button("Go to 2. Depart").press("Enter");
  const title = page.getByRole("heading", { name: "Shot 2 · Depart" });
  const timing = page.getByLabel("Cut duration (seconds)", { exact: true });
  const before = await timing.boundingBox();
  await button("Advanced").press("Enter");
  await expect(page.getByLabel("Scene name")).toBeFocused();
  await page.getByLabel("Continuity intent").press("Tab");
  const dialogue = page.getByLabel("Shot dialogue");
  await expect(dialogue).toBeFocused();
  for (const field of [title, timing, dialogue, button("References")])
    await expect(field).toBeInViewport({ ratio: 0.999 });
  expect(await timing.boundingBox()).toEqual(before);
  await page.keyboard.type("Last call!");
  await button("Shot").press("Enter");
  await expect(page.getByLabel("Render prompt", { exact: true })).toBeFocused();
  await expect(dialogue).toHaveValue("Last call!");
});
test("Expanding and closing keeps the insertion point and only saves the selected shot", async ({
  page,
  propose,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await propose([shot("Arrive", "wan-text@1"), shot("Depart", "wan-text@1")]);
  await button("Use this plan").press("Enter");
  await button("Go to 2. Depart").press("Enter");
  const prompt = page.getByRole("textbox", {
    name: "Render prompt",
    exact: true,
  });
  const prefix = "z".repeat(2100);
  await prompt.fill(`${prefix}End`);
  await prompt.press("Control+End");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
  await prompt.press("Tab");
  await page.keyboard.press("Enter");
  const editor = page
    .getByRole("dialog", { name: "Shot 2 prompt editor" })
    .getByRole("textbox");
  await expect(editor).toBeFocused();
  await expect(editor).toHaveJSProperty("selectionStart", prefix.length);
  await page.keyboard.type("Rain");
  await editor.press("Escape");
  await expect(button("Expand editor for shot 2")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveJSProperty("selectionStart", prefix.length + 4);
  await page.keyboard.type(" falls. ");
  const edited = `${prefix}Rain falls. End`;
  await expect(prompt).toHaveValue(edited);
  expect(
    await prompt.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await button("Save storyboard").press("Enter");
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    /Saved revision [1-9]/,
  );
  await page.reload();
  await button("Go to 1. Arrive").press("Enter");
  await expect(prompt).toHaveValue("Arrive");
  await button("Go to 2. Depart").press("Enter");
  await expect(prompt).toHaveValue(edited);
});
