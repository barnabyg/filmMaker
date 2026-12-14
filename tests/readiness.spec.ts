import { expect, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

test("persistent controls can generate a saved revision without a planner", async ({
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
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await page.getByRole("button", { name: "Add first shot" }).click();
    await page.getByLabel("Render prompt", { exact: true }).fill("Red light");
    const controls = page.getByRole("region", { name: "Storyboard controls" });
    const generate = controls.getByRole("button", { name: "Generate film" });
    await expect(generate).toBeDisabled();
    await expect(generate).toHaveAccessibleDescription(/save.*storyboard/i);
    await controls.getByRole("button", { name: "Save storyboard" }).click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await expect(generate).toBeEnabled();
    await expect(controls.getByLabel("Planner and Qwen4")).toContainText(
      "Unavailable",
    );
    await expect(controls.getByLabel("GPU activity")).toContainText(
      "GPU handoff",
    );
    await expect(controls.getByLabel("GPU activity")).toContainText("Idle");
    await expect(controls.getByLabel("Workflow check")).toContainText(
      "Workflow ready",
    );
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByText("Export settings", { exact: true }).click();
    await page.getByLabel("Export frame rate").focus();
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
      else await controls.scrollIntoViewIfNeeded();
      for (const name of [
        "Save storyboard",
        "Check storyboard",
        "Generate film",
      ])
        await expect(
          controls.getByRole("button", { name, exact: true }),
        ).toBeInViewport({ ratio: 1 });
    }
    expect(generator.submissions).toHaveLength(0);
    await generate.click();
    await expect(
      page.getByText("Rendering film · storyboard revision 1"),
    ).toBeVisible();
    await expect.poll(() => generator.submissions.length).toBe(1);
    expect(generator.submissions[0]["5"].inputs.text).toBe("Red light");
    await expect(generate).toBeDisabled();
    await expect(generate).toHaveAccessibleDescription(/current film job/i);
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
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    const controls = page.getByRole("region", { name: "Storyboard controls" });
    const generate = controls.getByRole("button", { name: "Generate film" });
    const save = controls.getByRole("button", {
      name: "Save storyboard",
    });
    await page.getByRole("button", { name: "Add first shot" }).click();
    await expect(generate).toHaveAccessibleDescription(/Shot 1.*prompt/i);
    const details = controls.getByRole("button", {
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
    await expect(generate).toHaveAccessibleDescription(/checking/i);
    await expect(save).toBeEnabled();
    resume();
    await save.click();
    await expect(generate).toBeEnabled();
    await page.getByText("Export settings", { exact: true }).click();
    await page.getByLabel("Export width").fill("3");
    await expect(generate).toBeDisabled();
    await expect(generate).toHaveAccessibleDescription(
      /even export dimensions/i,
    );
    await page.getByLabel("Export width").fill("320");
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
    const generate = controls.getByRole("button", { name: "Generate film" });
    await expect(generate).toHaveAccessibleDescription(
      /storage is temporarily unavailable.*retry/i,
    );
    await expect(generate).toBeDisabled();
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
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await page.getByRole("button", { name: "Add first shot" }).click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Empty crossing");
    const controls = page.getByRole("region", { name: "Storyboard controls" });
    await controls.getByRole("button", { name: "Save storyboard" }).click();
    const generate = controls.getByRole("button", { name: "Generate film" });
    await expect(generate).toBeEnabled();
    generator.faults.missingNode = "UNETLoader";
    await generate.click();
    await expect(generate).toHaveAccessibleDescription(
      /UNETLoader.*Check storyboard/i,
    );
    await expect(generate).toBeDisabled();
    generator.faults.missingNode = "";
    await controls.getByRole("button", { name: "Check storyboard" }).click();
    await expect(generate).toBeEnabled();
    const prompt = page.getByLabel("Render prompt", { exact: true });
    await page.route("**/films", async (route) => {
      if (route.request().method() !== "POST") return route.continue();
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
    await controls.getByRole("button", { name: "Check storyboard" }).click();
    await expect(failure).toBeHidden();
    await expect(generate).toHaveAccessibleDescription(/save.*storyboard/i);
    expect(generator.submissions).toHaveLength(0);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
