import { expect, test as base, type Page } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

const test = base.extend<{ project: Page }>({
  project: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("generator"));
    try {
      const studio = await startStudio(
        info.outputPath("library"),
        generator.url,
      );
      try {
        await page.goto(studio.url);
        await page.getByLabel("Project name").fill("Night train");
        await page.getByLabel("Full H3 takes").uncheck();
        await page.getByRole("button", { name: "Create project" }).click();
        await page
          .getByRole("button", { name: "Storyboard", exact: true })
          .click();
        await expect(
          page.getByRole("status", { name: "Storyboard status" }),
        ).toContainText("Saved revision 0");
        await use(page);
      } finally {
        await studio.stop();
      }
    } finally {
      await generator.stop();
    }
  },
});

test("opening the brief focuses Scenario and waits for an explicit plan request", async ({
  project: page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      /\/(storyboard(\/plan)?|films|takes)$/.test(request.url())
    )
      requests.push(request.url());
  });
  const scenario = page.getByRole("textbox", { name: "Scenario" });
  const stage = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(stage("Storyboard")).toHaveAttribute("aria-current", "step");
  await expect(scenario).toBeHidden();
  await stage("Plan from a brief").press("Enter");
  await expect(stage("Plan shots")).toBeDisabled();
  await expect(scenario).toBeFocused();
  await expect(scenario).toBeInViewport({ ratio: 1 });
  await page.keyboard.type("A passenger boards the night train.");
  await expect(page.getByRole("button", { name: "Plan shots" })).toBeEnabled();
  const emphasis = await stage("Plan shots").evaluate(
    (button) => getComputedStyle(button).backgroundColor,
  );
  await expect(stage("Save storyboard")).not.toHaveCSS(
    "background-color",
    emphasis,
  );
  await stage("Review & export").press("Enter");
  await expect(scenario).toBeHidden();
  await expect(stage("Review & export")).toHaveAttribute(
    "aria-current",
    "step",
  );
  await stage("Create").press("Space");
  await expect(scenario).toHaveValue("A passenger boards the night train.");
  await scenario.press("Tab");
  await expect(page.getByLabel("Target runtime")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByText("Film format", { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("radio", {
      name: /Make a first cut|Show me the storyboard first/,
    }),
  ).toHaveCount(0);
  await expect(page.getByLabel("First cut mode")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Render draft|Render final now/ }),
  ).toHaveCount(0);
  for (const name of [
    "Choose characters",
    "New character",
    "Open Characters library",
    "Choose settings",
    "New setting",
    "Open Settings library",
  ]) {
    await expect(stage(name)).toBeFocused();
    await page.keyboard.press("Tab");
  }
  await expect(stage("Plan shots")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Plan timed beats" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByText("Planning options", { exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Visual style")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Supplied dialogue")).toHaveCount(0);
  await expect(page.getByLabel("Planning workflow")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Choose images" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");

  const permission = page.getByLabel("Allow automatic image generation");
  await expect(permission).toBeFocused();
  await page.keyboard.press("Space");
  await expect(permission).not.toBeChecked();

  expect(requests).toHaveLength(0);
});

test("a two-part brief has one total and browser history preserves the editor", async ({
  project: page,
}) => {
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const scenario = page.getByLabel("Scenario");
  await scenario.fill("One second of rain followed by one second of lightning");
  await expect(page.getByLabel("Target runtime")).toHaveValue("2");
  await expect(
    page.getByRole("button", { name: "Plan timed beats" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Plan shots" })).toBeEnabled();
  await page.getByRole("button", { name: "Render", exact: true }).click();
  await page.goBack();
  await expect(scenario).toBeVisible();
  await expect(scenario).toHaveValue(/lightning/);
  await page.goForward();
  await expect(
    page.getByRole("button", { name: "Render", exact: true }),
  ).toHaveAttribute("aria-current", "step");
});

test("missing H3 input leads to the image picker or a text-only shot", async ({
  project: page,
}) => {
  await page.getByRole("button", { name: "Add first shot" }).click();
  await page.getByLabel("Render prompt", { exact: true }).fill("Rain");
  await page.getByRole("button", { name: "Fix references" }).click();
  await expect(
    page.getByRole("button", { name: "Choose setting for shot 1" }),
  ).toBeFocused();
  await page
    .getByRole("button", { name: /Use Wan text without images/ })
    .click();
  await expect(page.getByLabel("Workflow check")).toContainText(
    "Workflow ready",
  );
});

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });
    test("start a storyboard and type into each new shot", async ({
      project: page,
    }) => {
      const first = page.getByRole("button", { name: "Add first shot" });
      await expect(first).toBeInViewport({ ratio: 1 });
      await expect(
        page.getByRole("button", { name: "Plan from a brief" }),
      ).toBeInViewport({ ratio: 1 });
      await first.focus();
      await page.keyboard.press("Enter");
      const prompt = page.getByRole("textbox", {
        name: "Render prompt",
        exact: true,
      });
      await expect(prompt).toBeFocused();
      await expect(prompt).toBeInViewport({ ratio: 1 });
      await page.keyboard.type("Train at dusk");
      await expect(
        page.getByRole("button", { name: /^1\. Train at dusk/, pressed: true }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: /^2\./ })).toHaveCount(0);
      await page.getByRole("button", { name: "Add shot", exact: true }).click();
      await expect(prompt).toBeFocused();
      await expect(prompt).toBeInViewport({ ratio: 1 });
      await page.keyboard.type("Train at dawn");
      await expect(
        page.getByRole("button", { name: /^2\. Train at dawn/, pressed: true }),
      ).toBeVisible();
    });
  });
}

test("on a phone, the storyboard follows the preview and card editing has a keyboard round trip", async ({
  project: page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Add first shot" }).click();
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill("Station clock");
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  await prompt.fill("Departing train");

  const preview = page.getByRole("heading", { name: "Preview", exact: true });
  const rail = page.getByRole("heading", { name: "Storyboard", exact: true });
  const inspector = page.getByLabel("Render prompt", { exact: true });
  const [previewTop, railTop, inspectorTop] = await Promise.all(
    [preview, rail, inspector].map((heading) =>
      heading.evaluate((element) => element.getBoundingClientRect().top),
    ),
  );
  expect(previewTop).toBeLessThan(railTop);
  expect(railTop).toBeLessThan(inspectorTop);

  const card = page.getByRole("button", { name: /^1\. Station clock/ });
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(prompt).toBeFocused();
  await expect(prompt).toBeInViewport({ ratio: 1 });
  await prompt.fill("Station clock strikes");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Expand editor" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Use manual prompt" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  const duration = page.getByLabel("Cut duration (seconds)", { exact: true });
  await expect(duration).toBeFocused();
  await duration.fill("2");
  const back = page.getByRole("button", { name: "Back to shot 1" });
  const actions = [
    back,
    page.getByRole("button", { name: "Move down", exact: true }),
    page.getByRole("button", { name: "Lock shot", exact: true }),
    page.getByRole("button", { name: "Manage images" }),

    page.getByRole("button", { name: "Choose setting for shot 1" }),
    page.getByRole("button", { name: /Use Wan text without images/ }),
  ];
  for (const action of actions) {
    await page.keyboard.press("Tab");
    await expect(action).toBeFocused();
  }
  await page.keyboard.press("Tab");
  const advanced = page.getByText("Advanced shot inputs", { exact: true });
  await expect(advanced).toBeFocused();
  const scene = page.getByLabel("Scene name");
  await expect(scene).toBeHidden();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(scene).toBeFocused();
  await scene.fill("Platform");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(scene).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(scene).toHaveValue("Platform");
  await page.keyboard.press("Enter");
  for (const action of actions.toReversed()) {
    await page.keyboard.press("Shift+Tab");
    await expect(action).toBeFocused();
  }
  await page.keyboard.press("Enter");
  const renamed = page.getByRole("button", {
    name: /^1\. Platform · Station clock strikes/,
  });
  await expect(renamed).toBeFocused();
  await expect(renamed).toBeInViewport({ ratio: 1 });
  await expect(renamed).toContainText("2 s");
});

test("on a laptop the prompt, duration and save action stay together while settings retain their values", async ({
  project: page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.getByRole("button", { name: "Add first shot" }).click();
  await page
    .getByLabel("Render prompt", { exact: true })
    .fill("Board the train");
  await expect(
    page.getByRole("heading", { name: "Shot 1 · Board the train" }),
  ).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel("Storyboard status")).toBeInViewport({
    ratio: 1,
  });
  await expect(
    page.getByRole("button", { name: "Save storyboard", exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await expect(
    page.getByLabel("Cut duration (seconds)", { exact: true }),
  ).toBeInViewport({ ratio: 1 });
  const brief = page.getByRole("button", { name: "Create", exact: true });
  const scenario = page.getByLabel("Scenario");
  await brief.click();
  await scenario.fill("Steam rises above the platform.");
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await expect(scenario).toBeHidden();
  await brief.click();
  await expect(scenario).toHaveValue("Steam rises above the platform.");
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  const settings = page.getByText("Film format", { exact: true });
  const rate = page.getByLabel("Film frame rate");
  await expect(rate).toBeHidden();
  await settings.click();
  await rate.fill("24");
  await settings.click();
  await expect(rate).toBeHidden();
  await settings.click();
  await expect(rate).toHaveValue("24");
  await page
    .getByRole("button", { name: "Review & export", exact: true })
    .click();
  await expect(rate).toHaveValue("24");
  await rate.fill("25");
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await expect(rate).toHaveValue("25");
  await expect(rate).toBeInViewport({ ratio: 1 });
});

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]) {
  test.describe(`Desktop ${viewport.width}`, () => {
    test.use({ viewport });
    test("edit and save without losing the preview or storyboard", async ({
      project: page,
    }) => {
      const preview = page.getByRole("heading", {
        name: "Preview",
        exact: true,
      });
      const board = page.getByRole("heading", {
        name: "Storyboard",
        exact: true,
      });
      const status = page.getByLabel("Storyboard status");
      const save = page.getByRole("button", {
        name: "Save storyboard",
        exact: true,
      });
      async function expectWorkspace() {
        for (const item of [preview, board, status, save]) {
          await expect(item).toBeInViewport({ ratio: 1 });
        }
        expect(
          await page.evaluate(() => ({
            width: document.documentElement.scrollWidth,
            height: document.documentElement.scrollHeight,
          })),
        ).toEqual(viewport);
      }
      await expectWorkspace();
      if (viewport.width === 1920) {
        for (const item of [status, save])
          expect((await item.boundingBox())?.y).toBeLessThan(150);
      } else {
        expect((await status.boundingBox())?.y).toBeGreaterThan(
          viewport.height - 80,
        );
      }
      await page.getByRole("button", { name: "Add first shot" }).press("Enter");
      await expect(
        page.getByLabel("Render prompt", { exact: true }),
      ).toBeFocused();
      await page.keyboard.type("Train pulls in");
      await expect(status).toHaveText("Unsaved changes");
      await expectWorkspace();
      for (const name of [
        "Create",
        "Review & export",
        "Test render",
        "Storyboard",
      ]) {
        const stage = page.getByRole("button", { name, exact: true });
        await stage.press("Enter");
        await expect(stage).toBeInViewport({ ratio: 1 });
        await expect(status).toBeInViewport({ ratio: 1 });
        expect(
          await page.evaluate(() => ({
            width: document.documentElement.scrollWidth,
            height: document.documentElement.scrollHeight,
          })),
        ).toEqual(viewport);
        if (name === "Create")
          await expect(
            page.getByRole("button", { name: "Propose changes" }),
          ).toBeInViewport({ ratio: 1 });
        if (name === "Test render")
          await expect(page.getByLabel("Shot prompt")).toBeInViewport({
            ratio: 1,
          });
      }
      await expect(
        page.getByLabel("Render prompt", { exact: true }),
      ).toHaveValue("Train pulls in");
      // The H3 reference warning changes the height of the generation bar.
      await expect(page.getByLabel("Workflow check")).toContainText(
        /character image or a setting image/i,
      );
      const positions = await Promise.all(
        [preview, board, status].map((item) => item.boundingBox()),
      );
      await page
        .getByText("Advanced shot inputs", { exact: true })
        .press("Enter");
      const dialogue = page.getByLabel("Shot dialogue");
      for (
        let i = 0;
        i < 30 && !(await dialogue.evaluate((el) => el.matches(":focus")));
        i++
      )
        await page.keyboard.press("Tab");
      await expect(dialogue).toBeFocused();
      await expect(dialogue).toBeInViewport({ ratio: 1 });
      await expect(
        page.getByRole("button", { name: /^1\. Train pulls in/ }),
      ).toBeInViewport({ ratio: 1 });
      expect(
        await Promise.all(
          [preview, board, status].map((item) => item.boundingBox()),
        ),
      ).toEqual(positions);
      await page.keyboard.type("All aboard!");
      await save.click();
      await expect(status).toHaveText("Saved revision 1");
      await expectWorkspace();
    });
  });
}
for (const viewport of [
  { width: 390, height: 844 },
  { width: 683, height: 384 },
]) {
  test.describe(`Reflow at ${viewport.width}`, () => {
    test.use({ viewport });
    test("advanced inputs and project tools fit the narrow window", async ({
      project: page,
    }) => {
      await page.getByRole("button", { name: "Add first shot" }).click();
      await page
        .getByLabel("Render prompt", { exact: true })
        .fill("Train leaving");
      await page.getByText("Advanced shot inputs", { exact: true }).click();
      await page.getByLabel("Continuity intent").press("Tab");
      await expect(page.getByLabel("Shot dialogue")).toBeInViewport({
        ratio: 1,
      });
      await page.getByText("Test render", { exact: true }).click();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(viewport.width);
      await page
        .getByRole("button", { name: "Storyboard", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Save storyboard", exact: true })
        .click();
      await expect(page.getByLabel("Storyboard status")).toHaveText(
        "Saved revision 1",
      );
    });
  });
}
