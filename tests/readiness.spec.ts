import { expect, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

test("saving from film export advances the revision without submitting until Generate film", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Departure");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Add first shot" }).click();
    await page.getByLabel("Render prompt", { exact: true }).fill("Red light");
    const controls = page.getByRole("region", { name: "Film export" });
    const generate = controls.getByRole("button", { name: "Generate film" });
    await expect(generate).toBeDisabled();
    await expect(generate).toHaveAccessibleDescription(/save.*storyboard/i);
    await controls
      .getByRole("button", { name: "Save storyboard to generate" })
      .click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await expect(generate).toBeEnabled();
    expect(generator.submissions).toHaveLength(0);
    await generate.click();
    await expect(
      controls.getByText("Rendering film · storyboard revision 1"),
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
    const controls = page.getByRole("region", { name: "Film export" });
    const generate = controls.getByRole("button", { name: "Generate film" });
    const save = controls.getByRole("button", {
      name: "Save storyboard to generate",
    });
    await page.getByRole("button", { name: "Add first shot" }).click();
    await expect(generate).toHaveAccessibleDescription(/Shot 1.*prompt/i);
    await expect(save).toHaveCount(0);
    await page.route("**/storyboard/preflight", async (route) => {
      await held;
      await route.continue();
    });
    await page.getByLabel("Render prompt", { exact: true }).fill("Dusk");
    await expect(generate).toHaveAccessibleDescription(/checking/i);
    await expect(save).toHaveCount(0);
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
    const controls = page.getByRole("region", { name: "Film export" });
    const save = controls.getByRole("button", {
      name: "Save storyboard to generate",
    });
    await save.click();
    const generate = controls.getByRole("button", { name: "Generate film" });
    await expect(generate).toHaveAccessibleDescription(
      /storage is temporarily unavailable/i,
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
    await page.getByRole("button", { name: "Add first shot" }).click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Empty crossing");
    const controls = page.getByRole("region", { name: "Film export" });
    await controls
      .getByRole("button", { name: "Save storyboard to generate" })
      .click();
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
    expect(generator.submissions).toHaveLength(0);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
