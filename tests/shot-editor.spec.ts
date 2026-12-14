import { expect, test as base, type Page } from "@playwright/test";
import { generateFilm, startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";

const test = base.extend<{ editor: Page }>({
  editor: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("backend"));
    try {
      const studio = await startStudio(
        info.outputPath("library"),
        generator.url,
      );
      try {
        await page.goto(studio.url);
        await page.getByLabel("Project name").fill("Station");
        await page.getByRole("button", { name: "Create project" }).click();
        await page.getByLabel("Project workflow").selectOption("wan-text@1");
        await use(page);
      } finally {
        await studio.stop();
      }
    } finally {
      await generator.stop();
    }
  },
});

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]) {
  test(`keep the active card and preview visible while editing an overflowing rail at ${viewport.width}`, async ({
    editor: page,
  }) => {
    await page.setViewportSize(viewport);
    const add = page.getByRole("button", { name: "Add shot", exact: true });
    const prompt = page.getByLabel("Render prompt", { exact: true });
    await expect(add).toBeEnabled();
    const longPrompt = "Night train ".repeat(200);
    for (let i = 1; i <= 8; i++) {
      await add.press("Enter");
      await prompt.fill(`Platform ${i}. ${longPrompt}`);
    }
    const active = page.getByRole("button", {
      pressed: true,
      name: /Platform 8/,
    });
    await expect(active).toBeInViewport({ ratio: 1 });
    await expect(active).toContainText("No take");
    await expect(page.getByText("No take yet", { exact: true })).toBeInViewport(
      { ratio: 1 },
    );
    await expect(page.getByText("Total cut length · 8 s")).toBeInViewport({
      ratio: 1,
    });
    await expect(add).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: /^1\. Platform 1/ }).press("Enter");
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveValue(`Platform 1. ${longPrompt}`);
    await expect(
      page.getByLabel("Preview of shot 1", { exact: true }),
    ).toBeInViewport({ ratio: 1 });
    const move = page.getByRole("button", { name: "Move down" });
    await expect(move).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole("button", { name: "Lock shot", exact: true }),
    ).toBeInViewport({ ratio: 1 });
    for (let i = 0; i < 6; i++) await move.click();
    const moved = page.getByRole("button", {
      pressed: true,
      name: /^7\. Platform 1/,
    });
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Continuity intent").press("Tab");
    await expect(page.getByLabel("Shot dialogue")).toBeFocused();
    for (const item of [
      page.getByLabel("Shot dialogue"),
      page.getByLabel("Preview of shot 7"),
      moved,
      add,
      page.getByRole("button", { name: "Save storyboard", exact: true }),
      page.getByRole("button", { name: "Check storyboard", exact: true }),
      page.getByRole("button", { name: "Continue to generation", exact: true }),
    ]) {
      await expect(item).toBeInViewport({ ratio: 1 });
    }
    expect(
      await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        height: document.documentElement.scrollHeight,
      })),
    ).toEqual(viewport);
  });
}

test("shot options protect locked shots and return focus on dismissal", async ({
  editor: page,
}) => {
  await page.getByRole("button", { name: "Add first shot" }).click();
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill("Keep");
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  await prompt.fill("Discard");
  for (const number of [1, 2])
    await page.getByLabel(`Include shot ${number} in batch`).check();
  await page
    .getByRole("button", { name: "Lock selected shots", exact: true })
    .click();
  const options = page.getByRole("button", { name: "Shot options" });
  const remove = page.getByRole("button", { name: "Remove shot" });
  await expect(remove).toBeHidden();
  await expect(options).toBeVisible();
  await options.press("Enter");
  await expect(remove).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(options).toBeFocused();
  await page.getByRole("button", { name: "Unlock selected shots" }).click();
  await page.getByRole("button", { name: "Clear selection" }).click();
  await options.click();
  await expect(remove).toHaveAccessibleDescription(
    /removes shot 2 from the storyboard/i,
  );
  await remove.click();
  await expect(prompt).toHaveValue("Keep");
  await expect(options).toBeFocused();
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.reload();
  await expect(prompt).toHaveValue("Keep");
  await expect(page.getByRole("button", { name: /Discard/ })).toHaveCount(0);
});

test("a saved take that cannot play is distinct from a new shot", async ({
  editor: page,
}) => {
  await page.getByRole("button", { name: "Add first shot" }).click();
  await page
    .getByLabel("Render prompt", { exact: true })
    .fill("The train leaves");
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.route("**/api/takes/*/media", (route) =>
    route.fulfill({ status: 404 }),
  );
  await generateFilm(page);
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  const preview = page.getByLabel("Preview of shot 1");
  await expect(preview.getByText("Media unavailable")).toBeVisible({
    timeout: 30000,
  });
  await expect(
    page.getByRole("button", { name: /1\. The train leaves.*Unavailable/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  await expect(page.getByLabel("Preview of shot 2")).toContainText(
    "No take yet",
  );
  await page.unroute("**/api/takes/*/media");
  await page.getByRole("button", { name: /1\. The train leaves/ }).click();
  await expect(preview.getByLabel("Selected shot preview")).toHaveJSProperty(
    "error",
    null,
  );
  await expect(
    page.getByRole("button", { name: /1\. The train leaves.*Take ready/ }),
  ).toBeVisible();
});
