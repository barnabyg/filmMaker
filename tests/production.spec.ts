import { expect, test } from "@playwright/test";
import { generateFilm, startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";

test("a legacy shot keeps its preset until a film format replaces it", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const { id } = await (
      await page.request.post(`${studio.url}/api/projects`, {
        data: { name: "Archive" },
      })
    ).json();
    const endpoint = `${studio.url}/api/projects/${id}`;
    const legacy = {
      ...blankStoryboard(),
      shots: [
        {
          ...blankShot(),
          prompt: "Train arrives",
          inputs: { nativePreset: "portrait" },
        },
      ],
    };
    const saved = await page.request.post(`${endpoint}/storyboard`, {
      data: legacy,
    });
    expect(saved.ok()).toBeTruthy();
    await page.goto(`${studio.url}?project=${id}`);
    await page.getByText("Film format", { exact: true }).click();
    await expect(page.getByLabel("Aspect ratio")).toHaveValue("");
    await expect(page.getByLabel("Generation quality")).toHaveCount(0);
    await page.getByLabel("Aspect ratio").selectOption("square");
    await page.getByLabel("Generation quality").selectOption("square-large");
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await page.reload();
    await page.getByText("Film format", { exact: true }).click();
    await expect(page.getByLabel("Generation quality")).toHaveValue(
      "square-large",
    );
    // A stale client's dimensions cannot override the saved format.
    const result = await page.request.post(`${endpoint}/films`, {
      data: { revision: 2, settings: { width: 480, height: 320, fps: 24 } },
    });
    expect((await result.json()).latest.settings).toEqual({
      width: 640,
      height: 640,
      fps: 24,
    });
    await expect.poll(() => generator.submissions.length).toBe(1);
    expect(generator.submissions[0]["7"].inputs).toMatchObject({
      width: 640,
      height: 640,
    });
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("a character's shot inherits the project opening image and scene workflow, then pins its edited prompt", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Last train");
    await page.getByLabel("Full H3 takes").uncheck();
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    const open = page.getByRole("button", { name: "Manage images" });
    await expect(open).toBeVisible();
    await open.press("Enter");
    const close = page.getByRole("button", { name: "Close images" });
    await expect(close).toBeFocused();
    await page.getByLabel("Import reference").setInputFiles({
      name: "rider.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPSkAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await page.getByLabel("Reference name").fill("Night rider");
    await page.getByLabel("Reference category").selectOption("Opening image");
    await page.getByLabel("Persistent details").fill("Yellow raincoat");
    await expect(page.getByRole("img", { name: "Night rider" })).toBeInViewport(
      { ratio: 1 },
    );
    await page.keyboard.press("Escape");
    await expect(open).toBeFocused();
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Scene name").fill("Station");
    await page.getByLabel("Edit settings for").selectOption("project");
    await page.getByText("Film format", { exact: true }).click();
    await page.getByLabel("Aspect ratio").selectOption("portrait");
    await page.getByLabel("Reference overrides").selectOption("custom");
    await page
      .getByLabel("Opening image input")
      .selectOption({ label: "Night rider" });
    await page.getByLabel("Edit settings for").selectOption("scene");
    await page.getByLabel("Scene workflow").selectOption("wan-opening@1");
    await page.getByLabel("Edit settings for").selectOption("shot");
    const quality = page.getByLabel("Generation quality");
    await expect(quality.locator("option:checked")).toHaveText(
      "Draft · 432 × 768",
    );
    await quality.selectOption("portrait-large");
    await expect(quality.locator("option:checked")).toHaveText(
      "High · 720 × 1280",
    );
    await quality.selectOption("portrait");
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Rider waits under the station clock.");
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await page.reload();
    await open.click();
    await page
      .getByRole("button", { name: "Night rider", exact: true })
      .click();
    await page.getByRole("button", { name: "Edit shot 1" }).click();
    await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
      "Rider waits under the station clock.",
    );
    const card = page.getByRole("button", {
      name: /^1\. Station · Rider waits/,
    });
    const thumbnail = card.getByRole("img", { name: "Night rider" });
    await expect(thumbnail).toBeInViewport({ ratio: 1 });
    await expect(thumbnail).toHaveJSProperty("naturalWidth", 1);
    await expect(card.getByText("1 s", { exact: true })).toBeInViewport({
      ratio: 1,
    });
    await page.screenshot({ path: info.outputPath("desktop-production.png") });
    await generateFilm(page);
    await expect.poll(() => generator.submissions.length).toBe(1);
    expect(generator.submissions[0]["7"].class_type).toBe("WanImageToVideo");
    expect(generator.submissions[0]["7"].inputs).toMatchObject({
      width: 432,
      height: 768,
    });
    expect(generator.submissions[0]["5"].inputs.text).toBe(
      "Rider waits under the station clock.",
    );
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
test("preflight checks the final shot before GPU submission and freezes registered LoRAs in the generated graph", async ({
  page,
}, info) => {
  const gen = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), gen.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Night signals");
    await page.getByLabel("Full H3 takes").uncheck();
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    for (const prompt of ["Establish station", "Follow rider"]) {
      await page.getByRole("button", { name: "Add shot", exact: true }).click();
      await page.getByLabel("Render prompt", { exact: true }).fill(prompt);
    }
    await page.getByLabel("Cut duration (seconds)", { exact: true }).fill("5");
    const duration = page.getByLabel("Cut duration (seconds)", { exact: true });
    await duration.fill("0.0625");
    await page.getByText("Film format", { exact: true }).click();
    await page.getByLabel("Film frame rate").fill("1");
    await expect(
      page.getByRole("status", { name: "Workflow check" }),
    ).toContainText("Duration is less than one export frame");

    await page.getByRole("button", { name: "Check storyboard" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "Shot 2: Duration is less than one export frame",
    );
    await duration.fill("5");
    await page.getByLabel("Film frame rate").fill("16");
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("LoRA overrides").selectOption("custom");
    await page.getByLabel("Aspect ratio").selectOption("square");
    await page.getByRole("button", { name: "Register installed LoRA" }).click();
    await page.getByLabel("Installed LoRA file").fill("missing.safetensors");
    await page.getByLabel("Compatible workflow").selectOption("wan-text@1");
    await page.getByLabel("Noise stage").selectOption("low");
    await page.getByLabel("Strength", { exact: true }).fill(".65");
    await page.getByLabel("Trigger words").fill("NIGHTRIDER");
    await page.getByRole("button", { name: "Insert trigger words" }).click();
    await page.getByRole("button", { name: "Check storyboard" }).click();
    await expect(page.getByRole("alert")).toContainText(
      /Shot 2.*missing.safetensors/,
    );
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    const generate = page.getByRole("button", { name: "Render final now" });
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await expect(generate).toHaveAccessibleDescription(
      /Shot 2.*missing.safetensors/,
    );
    await expect(generate).toBeDisabled();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByRole("button", { name: /^1\. Establish station/ }).click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Station at midnight");
    await expect(
      page.getByRole("status", { name: "Workflow check" }),
    ).toContainText(/Shot 2.*missing.safetensors/);
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await expect(generate).toHaveAccessibleDescription(
      /Shot 2.*missing.safetensors/,
    );
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Save storyboard", exact: true }),
    ).toBeEnabled();
    await page.getByRole("button", { name: /^2\. Follow rider/ }).click();
    expect(gen.submissions).toHaveLength(0);
    await page
      .getByLabel("Installed LoRA file")
      .fill("night-rider.safetensors");
    await page.getByRole("button", { name: "Check storyboard" }).click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      "2 shots ready",
    );
    expect(gen.submissions).toHaveLength(0);
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await generateFilm(page);
    await expect.poll(() => gen.submissions.length, { timeout: 30000 }).toBe(2);
    expect(gen.submissions[1]["5"].inputs.text).toBe("Follow rider NIGHTRIDER");
    expect(gen.submissions[1]["7"].inputs.length).toBe(81);
    expect(gen.submissions[0]["7"].inputs).toMatchObject({
      width: 384,
      height: 384,
    });
    expect(gen.submissions[1]["7"].inputs).toMatchObject({
      width: 384,
      height: 384,
    });
    expect(gen.submissions[1]["16"].inputs).toMatchObject({
      model: ["2", 0],
      lora_name: "night-rider.safetensors",
      strength_model: 0.65,
    });
  } finally {
    await studio.stop();
    await gen.stop();
  }
});

test("a long reference library keeps the last keyboard selection, preview and generation controls in reach", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Storyboard");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Full H3 takes").uncheck();
    await button("Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await button("Add first shot").click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Station at dawn");
    await button("Manage images").click();
    const upload = page.getByLabel("Import reference");
    const name = page.getByLabel("Reference name");
    for (let i = 1; i <= 20; i++) {
      const filename = `Station ${i}.png`;
      await upload.setInputFiles({
        name: filename,
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPSkAAAAASUVORK5CYII=",
          "base64",
        ),
      });
      await expect(name).toHaveValue(filename);
    }
    for (const viewport of [
      { width: 1366, height: 768 },
      { width: 1920, height: 1080 },
      { width: 390, height: 844 },
      { width: 683, height: 384 },
    ]) {
      await page.setViewportSize(viewport);
      await button("Close images").focus();
      for (let i = 0; i <= 20; i++) await page.keyboard.press("Tab");
      const last = button("Station 20.png");
      await expect(last).toBeFocused();
      await expect(last).toBeInViewport({ ratio: 1 });
      await last.press("Enter");
      await expect(last).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press("Tab");
      await expect(name).toBeFocused();
      await expect(name).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(viewport.width);
      if (viewport.width >= 960) {
        expect(
          await page.evaluate(() => document.documentElement.scrollHeight),
        ).toBe(viewport.height);
        await expect(button("Close images")).toBeInViewport({ ratio: 1 });
        await expect(
          page.getByRole("img", { name: "Station 20.png" }),
        ).toBeInViewport({ ratio: 1 });
      }
      await page.screenshot({
        path: info.outputPath(`library-${viewport.width}.png`),
      });
    }
    await button("Close images").click();
    for (const action of [
      "Save storyboard",
      "Save & continue to render",
      "Check storyboard",
    ])
      await expect(button(action)).toBeVisible();
    await button("Render").press("Enter");
    await expect(button("Render final now")).toBeDisabled();
    await button("Go to storyboard").press("Enter");
    await button("Manage images").click();
    await expect(name).toHaveValue("Station 20.png");
    await expect(button("Station 20.png")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await page.keyboard.press("Escape");
    await expect(button("Manage images")).toBeFocused();
    await button("Add shot").click();
    await expect(page.getByLabel("Preview of shot 2")).toContainText(
      "No take yet",
    );
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
