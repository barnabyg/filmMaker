import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";

test("a character's shot inherits the project opening image and scene workflow, then pins its edited prompt", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Last train");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByLabel("Import reference").setInputFiles({
      name: "rider.png",
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPSkAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await page.getByLabel("Reference name").fill("Night rider");
    await page.getByLabel("Reference category").selectOption("Character");
    await page.getByLabel("Persistent details").fill("Yellow raincoat");
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Scene name").fill("Station");
    await page.getByLabel("Edit settings for").selectOption("project");
    const size = page.getByRole("combobox", { name: /Native resolution/ });
    await size.selectOption("portrait");
    await page.getByLabel("Reference overrides").selectOption("custom");
    await page
      .getByLabel("Opening image input")
      .selectOption({ label: "Night rider" });
    await page.getByLabel("Edit settings for").selectOption("scene");
    await page.getByLabel("Scene workflow").selectOption("wan-opening@1");
    await page.getByLabel("Edit settings for").selectOption("shot");
    await expect(size.locator("option:checked")).toHaveText(
      "Inherit · 9:16 · 432 × 768",
    );
    await size.selectOption("wide-large");
    await expect(size).toHaveAccessibleDescription(/High GPU memory risk/);
    await size.selectOption("");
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
    await page
      .getByRole("button", { name: "Night rider", exact: true })
      .click();
    await page.getByRole("button", { name: "Edit shot 1" }).click();
    await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
      "Rider waits under the station clock.",
    );
    const card = page.getByRole("button", { name: /^1\. Rider waits/ });
    const thumbnail = card.getByRole("img", { name: "Night rider" });
    await expect(thumbnail).toBeInViewport({ ratio: 1 });
    await expect(thumbnail).toHaveJSProperty("naturalWidth", 1);
    await expect(card.getByText("1 s", { exact: true })).toBeInViewport({
      ratio: 1,
    });
    await page.screenshot({ path: info.outputPath("desktop-production.png") });
    await page.getByRole("button", { name: "Generate film" }).click();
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
    await page.getByRole("button", { name: "Create project" }).click();
    for (const prompt of ["Establish station", "Follow rider"]) {
      await page.getByRole("button", { name: "Add shot", exact: true }).click();
      await page.getByLabel("Render prompt", { exact: true }).fill(prompt);
    }
    await page.getByLabel("Cut duration (seconds)", { exact: true }).fill("5");
    const duration = page.getByLabel("Cut duration (seconds)", { exact: true });
    await duration.fill("0.0625");
    await page.getByText("Export settings", { exact: true }).click();
    await page.getByLabel("Export frame rate").fill("1");
    await expect(
      page.getByRole("status", { name: "Workflow check" }),
    ).toContainText("Duration is less than one export frame");

    await page.getByRole("button", { name: "Check storyboard" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "Shot 2: Duration is less than one export frame",
    );
    await duration.fill("5");
    await page.getByLabel("Export frame rate").fill("16");
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("LoRA overrides").selectOption("custom");
    await page
      .getByRole("combobox", { name: /Native resolution/ })
      .selectOption("square");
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
    const generate = page.getByRole("button", { name: "Generate film" });
    await expect(generate).toHaveAccessibleDescription(
      /Shot 2.*missing.safetensors/,
    );
    await expect(generate).toBeDisabled();
    await page.getByRole("button", { name: /^1\. Establish station/ }).click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Station at midnight");
    await expect(
      page.getByRole("status", { name: "Workflow check" }),
    ).toContainText(/Shot 2.*missing.safetensors/);
    await expect(generate).toHaveAccessibleDescription(
      /Shot 2.*missing.safetensors/,
    );
    await expect(
      page.getByRole("button", { name: "Save storyboard to generate" }),
    ).toHaveCount(0);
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
    await page.getByRole("button", { name: "Generate film" }).click();
    await expect.poll(() => gen.submissions.length, { timeout: 30000 }).toBe(2);
    expect(gen.submissions[1]["5"].inputs.text).toBe("Follow rider NIGHTRIDER");
    expect(gen.submissions[1]["7"].inputs.length).toBe(81);
    expect(gen.submissions[0]["7"].inputs).toMatchObject({
      width: 480,
      height: 320,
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
