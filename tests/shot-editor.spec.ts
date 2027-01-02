import { desktopSetups, desktopViewports } from "./desktop.ts";
import { expect, test as base, type Page } from "@playwright/test";
import { longPrompt } from "./long-prompt.ts";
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
        await page
          .getByRole("button", { name: "Storyboard", exact: true })
          .click();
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

for (const { screen, windowed, deviceScaleFactor } of desktopSetups)
  for (const viewport of [windowed, screen])
    test.describe(`Wide studio ${viewport.width}x${viewport.height}`, () => {
      test.use({ screen, viewport, deviceScaleFactor });
      test("keeps planning, shot editing and rendering actions above the workspace", async ({
        editor: page,
      }) => {
        const button = (name: string) =>
          page.getByRole("button", { name, exact: true });
        const topAction = async (name: string) => {
          const control = button(name);
          // Firefox rounds fractional intersections even for fully visible buttons.
          await expect(control).toBeInViewport({ ratio: 0.999 });
          expect((await control.boundingBox())?.y).toBeLessThan(220);
        };
        await button("Create").click();
        const scenario = page.getByRole("textbox", {
          name: "Scenario",
          exact: true,
        });
        await scenario.fill("A train arrives at the station.");
        await button("Film images").click();
        await page
          .getByLabel("Import reference")
          .setInputFiles([
            "examples/cyclist/approach.jpg",
            "examples/cyclist/rider.jpg",
            "examples/cyclist/signal-box.jpg",
          ]);
        await expect(button("signal-box.jpg")).toBeVisible();
        await button("Close images").click();

        for (const field of [
          scenario,
          page.getByLabel("Planning workflow"),
          page.getByLabel("Film frame rate"),
          button("Choose characters"),
          button("Choose images"),
          page.getByLabel(/Allow automatic image generation/),
        ]) {
          await expect(field).toBeInViewport({ ratio: 0.999 });
        }
        await topAction("Plan shots");
        await topAction("Plan timed beats");
        expect(
          await page.evaluate(() => [
            document.documentElement.scrollWidth,
            document.documentElement.scrollHeight,
          ]),
        ).toEqual([viewport.width, viewport.height]);
        await page.getByText("Film format", { exact: true }).click();
        await button("Storyboard").click();
        const prompt = page.getByLabel("Render prompt", { exact: true });
        for (const action of ["Train arrives", "Train departs"]) {
          await button("Add shot").click();
          await prompt.fill(action);
        }
        await button("Go to 1. Train arrives").click();
        await expect(prompt).toHaveValue("Train arrives");
        await button("References").click();
        await expect(button("Manage images")).toBeFocused();
        await button("Shot").click();
        await expect(prompt).toBeFocused();
        await topAction("Save storyboard");
        await topAction("Save & continue to render");
        await button("Save & continue to render").click();
        await topAction("Render final now");
        await topAction("Render draft for approval");
        await expect(
          page.getByRole("heading", { name: "Render order" }),
        ).toBeInViewport();
      });
    });

for (const viewport of desktopViewports) {
  test(`keep the active card and preview visible while editing an overflowing rail at ${viewport.width}x${viewport.height}`, async ({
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
    await expect(page.getByText("Total cut length · 40 s")).toBeInViewport({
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
      page.getByRole("button", {
        name: "Save & continue to render",
        exact: true,
      }),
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
    page.getByRole("button", { name: /^1\. The train leaves.*Unavailable/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  await expect(page.getByLabel("Preview of shot 2")).toContainText(
    "No take yet",
  );
  await page.unroute("**/api/takes/*/media");
  await page.getByRole("button", { name: /^1\. The train leaves/ }).click();
  await expect(preview.getByLabel("Selected shot preview")).toHaveJSProperty(
    "error",
    null,
  );
  await expect(
    page.getByRole("button", { name: /^1\. The train leaves.*Take ready/ }),
  ).toBeVisible();
});

test("rapidly reopening the prompt editor preserves its draft and focus", async ({
  editor: page,
}) => {
  await page.getByRole("button", { name: "Add first shot" }).click();
  const open = page.getByRole("button", { name: "Expand editor" });
  await open.click();
  const dialog = page.getByRole("dialog", { name: "Shot 1 prompt editor" });
  const expanded = dialog.getByRole("textbox", { name: "Render prompt" });
  await expanded.fill(longPrompt);
  // Reopen in the same turn before the browser delivers the queued close event.
  await dialog.evaluate(
    async (element, opener) => {
      const closed = new Promise<void>((resolve) =>
        element.addEventListener("close", () => resolve(), { once: true }),
      );
      (element as HTMLDialogElement).close();
      (opener as HTMLElement).click();
      await closed;
      await new Promise(requestAnimationFrame);
    },
    await open.elementHandle(),
  );
  await expect(expanded).toHaveValue(longPrompt);
  await expect(expanded).toBeFocused();
  await expanded.press("Escape");
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    longPrompt,
  );
});

test("expanded prompt keeps the selected shot draft until an explicit save", async ({
  editor: page,
}) => {
  const inline = page.getByLabel("Render prompt", { exact: true });
  await page.getByRole("button", { name: "Add first shot" }).click();
  await inline.fill("Night train");
  const save = page.getByRole("button", {
    name: "Save storyboard",
    exact: true,
  });
  const status = page.getByLabel("Storyboard status");
  await save.click();
  await expect(status).toHaveText("Saved revision 1");
  const open = page.getByRole("button", { name: "Expand editor" });
  await open.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Shot 1 prompt editor" });
  const expanded = dialog.getByRole("textbox", { name: "Render prompt" });
  await expect(expanded).toBeFocused();
  await expect(expanded).toHaveValue("Night train");
  await expect(dialog.getByRole("status")).toHaveText("11 / 12000 characters");
  await expanded.press("Escape");
  await expect(open).toBeFocused();
  await expect(status).toHaveText("Saved revision 1");
  await inline.fill(longPrompt);
  await open.press("Enter");
  await expect(expanded).toHaveValue(longPrompt);
  const edited = longPrompt.replace("Rain falls.", "Rain drums on the roof.");
  await expanded.fill(edited);
  await expect(dialog.getByRole("status")).toHaveText(
    `${edited.length} / 12000 characters`,
  );
  await dialog.getByRole("button", { name: "Close editor" }).press("Enter");
  await expect(open).toBeFocused();
  await expect(inline).toHaveValue(edited);
  await expect(status).toHaveText("Unsaved changes");
  await open.press("Enter");
  await expect(expanded).toHaveValue(edited);
  await expanded.press("Escape");
  await save.click();
  await expect(status).toHaveText("Saved revision 2");
  await page.reload();
  await expect(inline).toHaveValue(edited);
});

for (const viewport of desktopViewports) {
  test(`expanded prompt wraps without clipping at ${viewport.width}x${viewport.height}`, async ({
    editor: page,
  }) => {
    await page.setViewportSize(viewport);
    await page.getByRole("button", { name: "Add first shot" }).click();
    const inline = page.getByLabel("Render prompt", { exact: true });
    const open = page.getByRole("button", { name: "Expand editor" });
    const count = page.getByRole("status", { name: "Prompt characters" });
    await expect(count).toHaveText("0 / 12000");
    const counter = await count.boundingBox();
    const button = await open.boundingBox();
    if (!counter || !button) throw Error("Missing prompt controls");
    expect(counter.y + counter.height / 2).toBeCloseTo(
      button.y + button.height / 2,
      0,
    );
    await inline.fill(longPrompt);
    const height = await inline.evaluate((el) => el.clientHeight);
    await open.scrollIntoViewIfNeeded();
    await expect(open).toBeInViewport({ ratio: 1 });
    await open.click();
    const dialog = page.getByRole("dialog", { name: "Shot 1 prompt editor" });
    const expanded = dialog.getByRole("textbox");
    await expect(expanded).toBeFocused();
    expect(await expanded.evaluate((el) => el.clientHeight)).toBeGreaterThan(
      height,
    );
    for (const control of [
      dialog,
      expanded,
      dialog.getByRole("status"),
      dialog.getByRole("button", { name: "Close editor" }),
    ]) {
      await expect(control).toBeInViewport({ ratio: 1 });
      expect(
        await control.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1);
    }
    await expanded.press("Escape");
    await expect(open).toBeFocused();
    await expect(open).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(viewport.width);
    expect(
      await inline.evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  });
}

test("expanded prompt shows the same validation and limit as the inline field", async ({
  editor: page,
}) => {
  await page.getByRole("button", { name: "Add first shot" }).click();
  const prompt = page.getByRole("textbox", {
    name: "Render prompt",
    exact: true,
  });
  const open = page.getByRole("button", { name: "Expand editor" });
  await expect(prompt).toHaveAccessibleDescription("Enter a render prompt");
  await open.click();
  await expect(prompt).toHaveAccessibleDescription("Enter a render prompt");
  await expect(
    page
      .getByRole("dialog")
      .getByText("Enter a render prompt", { exact: true }),
  ).toBeInViewport({ ratio: 1 });
  const limit = "a".repeat(12000);
  await prompt.fill(`${limit}!`);
  await expect(prompt).toHaveValue(limit);
  await expect(prompt).toHaveAccessibleDescription("");
  await prompt.press("Escape");
  await expect(open).toBeFocused();
  await prompt.press("Control+End");
  await prompt.press("b");
  await expect(prompt).toHaveValue(limit);
});
