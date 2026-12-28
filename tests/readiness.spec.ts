import { expect, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

test("Generate can submit a saved revision without a planner", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(studio.url);
    await page.route("**/configuration/planner", (route) =>
      route.fulfill({ status: 503, json: {} }),
    );
    await page.getByLabel("Project name").fill("Departure");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await page.getByRole("button", { name: "Add first shot" }).click();
    await page.getByLabel("Render prompt", { exact: true }).fill("Red light");
    const controls = page.getByRole("region", { name: "Storyboard controls" });
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const generate = button("Render final now");
    for (const stage of [
      "Create",
      "Review & export",
      "Test render",
      "Storyboard",
    ]) {
      await button(stage).click();
      await expect(generate).toHaveCount(0);
    }
    await button("Save & continue to render").press("Enter");
    await expect(page.getByLabel("Film summary")).toContainText(
      "Saved revision 1",
    );
    await expect(generate).toBeEnabled();
    await page.reload();
    await button("Storyboard").click();
    await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
      "Red light",
    );
    await button("Continue to render").press("Enter");
    await expect(button("Render")).toHaveAttribute("aria-current", "step");
    await expect(page.getByLabel("Film summary")).toContainText(
      "Saved revision 1",
    );
    await expect(generate).toBeEnabled();
    await expect(controls.getByLabel("Storyboard status")).toBeHidden();
    const status = page.getByRole("status", { name: "Studio status" });
    await expect(status).toContainText("Idle");
    await expect(page.getByLabel("Workflow check")).toContainText(
      "Workflow ready",
    );
    const setup = page.getByRole("region", { name: "Film generation" });
    for (const [width, height] of [
      [1920, 1080],
      [390, 844],
      [683, 384],
      [1366, 768],
    ]) {
      await page.setViewportSize({ width, height });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      if (width >= 960)
        expect(
          await page.evaluate(() => document.documentElement.scrollHeight),
        ).toBeLessThanOrEqual(height);
      else await setup.scrollIntoViewIfNeeded();
      await expect(status).toBeInViewport({ ratio: 1 });
      for (const name of ["Check storyboard", "Render final now"])
        await expect(
          setup.getByRole("button", { name, exact: true }),
        ).toBeInViewport({ ratio: 1 });
    }
    expect(generator.submissions).toHaveLength(0);
    generator.faults.holdResponse = true;
    await generate.click();
    await expect(status).toContainText("Generating video");
    await expect(status).toContainText("Wan 2.2 · Video");
    await expect(status).not.toContainText("Idle");
    await expect(
      page.getByText("Rendering film · storyboard revision 1"),
    ).toBeVisible();
    await expect.poll(() => generator.submissions.length).toBe(1);
    expect(generator.submissions[0]["5"].inputs.text).toBe("Red light");
    await expect(setup).toBeHidden();
    await expect(page.getByRole("region", { name: "Film job" })).toContainText(
      "512 × 288 · 16 fps",
    );
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});

test("export controls explain invalid settings, incomplete shots and pending checks", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  let resume = () => {};
  const held = new Promise<void>((resolve) => {
    resume = resolve;
  });
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Night");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    const check = page.getByRole("button", { name: "Check storyboard" });
    await expect(check).toBeDisabled();
    await expect(check).toHaveAccessibleDescription(/add a shot/i);
    await page.getByRole("button", { name: "Go to storyboard" }).press("Enter");
    await expect(
      page.getByRole("button", { name: "Add first shot" }),
    ).toBeFocused();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    const controls = page.getByRole("region", { name: "Storyboard controls" });
    const generate = page.getByRole("button", { name: "Render final now" });
    const save = controls.getByRole("button", {
      name: "Save storyboard",
    });
    await page.getByRole("button", { name: "Add first shot" }).click();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await expect(generate).toHaveAccessibleDescription(/Shot 1.*prompt/i);
    const details = page.getByRole("button", {
      name: "Generation details",
    });
    await details.press("Enter");
    const correction = controls.getByRole("link", { name: /Shot 1.*prompt/i });
    await expect(correction).toBeVisible();
    await details.press("Enter");
    await expect(correction).toBeHidden();
    await expect(generate).toHaveAccessibleDescription(/Shot 1.*prompt/i);
    await details.press("Enter");
    await correction.press("Enter");
    await expect(page.getByLabel("Render prompt")).toBeFocused();
    await expect(save).toBeEnabled();
    await page.route("**/storyboard/preflight", async (route) => {
      await held;
      await route.continue();
    });
    await page.getByLabel("Render prompt", { exact: true }).fill("Dusk");
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await expect(generate).toHaveAccessibleDescription(/checking/i);
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await expect(save).toBeEnabled();
    resume();
    await save.click();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await expect(generate).toBeEnabled();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByText("Film format", { exact: true }).click();
    await page.getByLabel("Film frame rate").fill("121");
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await expect(generate).toBeDisabled();
    await expect(generate).toHaveAccessibleDescription(/a whole frame rate/i);
    await page.getByText("Film format", { exact: true }).click();
    await page.getByRole("button", { name: "Check storyboard" }).click();
    await page.getByRole("link", { name: /whole frame rate/i }).press("Enter");
    await expect(page.getByLabel("Film frame rate")).toBeFocused();
    await expect(generate).toBeVisible();
    await page.getByLabel("Film frame rate").fill("16");
    await expect(generate).toBeEnabled();
    expect(generator.submissions).toHaveLength(0);
  } finally {
    resume();
    await studio.stop();
    await generator.stop();
  }
});

test("an export save failure keeps the editable prompt and explains the retry", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Platform");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await page.getByRole("button", { name: "Add first shot" }).click();
    const prompt = page.getByLabel("Render prompt", { exact: true });
    await prompt.fill("Lights fade");
    await page.route(
      "**/storyboard",
      (route) =>
        route.fulfill({
          status: 503,
          json: { error: "Project storage is temporarily unavailable." },
        }),
      { times: 1 },
    );
    const controls = page.getByRole("region", { name: "Storyboard controls" });
    const save = controls.getByRole("button", {
      name: "Save storyboard",
    });
    await save.click();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    const generate = page.getByRole("button", { name: "Render final now" });
    await expect(generate).toHaveAccessibleDescription(
      /storage is temporarily unavailable.*retry/i,
    );
    await expect(generate).toBeDisabled();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await expect(prompt).toHaveValue("Lights fade");
    await expect(page.getByLabel("Storyboard status")).toContainText(
      "Unsaved changes",
    );
    await save.click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    expect(generator.submissions).toHaveLength(0);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("a generator change discovered at submission can be rechecked after the workflow is restored", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Crossing");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await page.getByRole("button", { name: "Add first shot" }).click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Empty crossing");
    const controls = page.getByRole("region", { name: "Storyboard controls" });
    await controls.getByRole("button", { name: "Save storyboard" }).click();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    const generate = page.getByRole("button", { name: "Render final now" });
    await expect(generate).toBeEnabled();
    generator.faults.missingNode = "UNETLoader";
    await generate.click();
    await expect(generate).toHaveAccessibleDescription(
      /UNETLoader.*Check storyboard/i,
    );
    await expect(generate).toBeDisabled();
    generator.faults.missingNode = "";
    await page.getByRole("button", { name: "Check storyboard" }).click();
    await expect(generate).toBeEnabled();
    const prompt = page.getByLabel("Render prompt", { exact: true });
    await page.route("**/films", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
      await page
        .getByRole("button", { name: "Storyboard", exact: true })
        .click();
      await prompt.fill("Edited during submission");
      await route.fulfill({
        status: 503,
        json: { error: "Generator disconnected", target: { field: "prompt" } },
      });
    });
    await generate.click();
    const failure = controls.getByRole("alert").filter({
      hasText: /revision 1.*Generator disconnected.*Check storyboard/i,
    });
    await expect(failure).toBeVisible();
    await expect(prompt).toHaveValue("Edited during submission");
    await expect(prompt).not.toHaveAttribute("aria-invalid", "true");
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await page.getByRole("button", { name: "Check storyboard" }).click();
    await expect(failure).toBeHidden();
    await expect(generate).toHaveAccessibleDescription(/save.*storyboard/i);
    expect(generator.submissions).toHaveLength(0);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
