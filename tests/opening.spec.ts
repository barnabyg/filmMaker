import { expect, test } from "@playwright/test";
import { writeFile, rename } from "node:fs/promises";
import { startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";

test("an imported opening frame survives moving its source, reuses its upload, and restores a missing backend copy", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  const bytes = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
  );
  const source = info.outputPath("opening.png");
  await writeFile(source, bytes);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Rainy platform");
    await page.getByRole("button", { name: "Create project" }).click();
    const workflow = page.getByLabel("Workflow", { exact: true });
    await workflow.selectOption("wan-opening@1");
    await page.getByLabel("Import opening image").setInputFiles(source);
    const preview = page.getByRole("img", { name: "Selected opening frame" });
    await expect(preview).toBeVisible();
    const imageId = await page
      .getByLabel("Opening frame", { exact: true })
      .inputValue();
    await rename(source, info.outputPath("moved.png"));
    const project = new URL(page.url()).search;
    await studio.stop();
    studio = await startStudio(library, generator.url);
    await page.goto(studio.url + project);
    await workflow.selectOption("wan-opening@1");
    await page
      .getByLabel("Opening frame", { exact: true })
      .selectOption(imageId);
    expect(
      await (
        await page.request.get(studio.url + (await preview.getAttribute("src")))
      ).body(),
    ).toEqual(bytes);
    await page
      .getByLabel("Motion prompt")
      .fill("Rain falls across the platform");
    await page.getByLabel("LoRA strength").fill("0.8");
    generator.faults.unavailableUploads = 1;
    for (let i = 1; i <= 3; i++) {
      if (i === 2)
        await page.getByLabel("LoRA", { exact: true }).selectOption("none");
      if (i === 3) generator.inputs.clear();
      await page.getByRole("button", { name: "Render shot" }).click();
      await expect(
        page.getByRole("button", { name: `Take ${i} · ready` }),
      ).toBeVisible({ timeout: 15000 });
      const graph = generator.submissions[i - 1];
      expect(graph["7"].class_type).toBe("WanImageToVideo");
      expect(graph["7"].inputs.start_image).toEqual(["15", 0]);
      const binding = String(graph["15"].inputs.image);
      expect(generator.inputs.get(binding)).toEqual(bytes);
      expect(generator.uploads).toHaveLength(i === 3 ? 2 : 1);
      if (i === 1) {
        await expect(
          page
            .getByRole("region", { name: "Take monitor" })
            .getByText("opening.png", { exact: true }),
        ).toBeVisible();
        expect(graph["16"].inputs.strength_model).toBe(0.8);
        expect(graph["17"].inputs.strength_model).toBe(0.8);
        await expect(page.getByText(/high · 0.8/)).toBeVisible();
      } else {
        expect(
          Object.values(graph).some(
            (node) => node.class_type === "LoraLoaderModelOnly",
          ),
        ).toBe(false);
      }
    }
    await expect(page.getByLabel("Take player")).toBeVisible();
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
