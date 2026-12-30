import { expect, test } from "@playwright/test";
import { writeFile, rename } from "node:fs/promises";
import {
  openStandaloneTestRender,
  generateFilm,
  startStudio,
} from "./studio.ts";
import { startGenerator } from "./generator.ts";

test("a blank opening frame generates a reusable project image from the prompt and seed", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Generated opening");
    await page.getByRole("button", { name: "Create project" }).click();
    await openStandaloneTestRender(page);
    const workflow = page.getByLabel("Workflow", { exact: true });
    await workflow.selectOption("wan-opening@1");
    await page
      .getByRole("form", { name: "Test take settings" })
      .getByRole("combobox", { name: /Test render size/ })
      .selectOption("square-large");
    const prompt = "A yellow bicycle outside a station. Leaves blow past.";
    await page.getByLabel("Motion prompt").fill(prompt);
    await page.getByLabel("Seed", { exact: true }).fill("314");
    generator.faults.missingNode = "SaveImage";
    const render = page.getByRole("button", { name: "Render test take" });
    await render.click();
    await expect(page.getByRole("alert")).toContainText(
      "ComfyUI node unavailable: SaveImage",
    );
    expect(generator.submissions).toHaveLength(0);
    generator.faults.missingNode = "";
    generator.faults.holdMedia = true;
    await render.click();
    await expect.poll(() => generator.mediaRequests).toBe(1);
    const [graph] = generator.submissions;
    expect(graph["5"].inputs.text).toBe(prompt);
    expect(graph["110"].inputs.noise_seed).toBe(314);
    expect(graph["110"].inputs).toMatchObject({ steps: 8, end_at_step: 4 });
    expect(graph["111"].inputs).toMatchObject({ steps: 8, start_at_step: 4 });
    expect(graph["107"].inputs.length).toBe(1);
    for (const node of ["107", "7"])
      expect(graph[node].inputs).toMatchObject({ width: 640, height: 640 });
    expect(graph["7"].inputs.start_image).toEqual(graph["113"].inputs.images);
    expect(generator.uploads).toHaveLength(0);
    const picker = page.getByLabel("Opening frame", { exact: true });
    const generated = picker.getByRole("option", { name: /Generated opening/ });
    const id = await generated.getAttribute("value");
    if (!id) throw Error("Missing generated opening image");
    const project = new URL(page.url()).search;
    await studio.stop();
    generator.faults.forgetHistory = true;
    generator.release();
    studio = await startStudio(library, generator.url);
    await page.goto(studio.url + project);
    await openStandaloneTestRender(page);
    await expect(page.getByLabel("Take player")).toBeVisible({
      timeout: 30000,
    });
    expect(generator.submissions).toHaveLength(1);
    generator.faults.forgetHistory = false;
    await workflow.selectOption("wan-opening@1");
    await picker.selectOption(id);
    await page.getByLabel("Motion prompt").fill("The bicycle rolls forward.");
    generator.faults.missingNode = "SaveImage";
    await render.click();
    await expect(
      page.getByRole("button", { name: "Take 2 · ready" }),
    ).toBeVisible({ timeout: 30000 });
    expect(generator.submissions[1]["113"]).toBeUndefined();
    expect(generator.uploads).toHaveLength(1);
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});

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
    await openStandaloneTestRender(page);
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
    await openStandaloneTestRender(page);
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
      await page.getByRole("button", { name: "Render test take" }).click();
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

test("a shot can override a project opening and compare the saved reference with its take", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Dusk");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button("Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await button("Manage images").click();
    const upload = page.getByLabel("Import reference");
    await upload.setInputFiles("examples/cyclist/rider.jpg");
    await expect(page.getByLabel("Reference name")).toHaveValue("rider.jpg");
    await button("Close images").click();
    await button("Add first shot").click();
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Edit settings for").selectOption("project");
    await page.getByLabel("Project workflow").selectOption("wan-opening@1");
    await page.getByLabel("Reference overrides").selectOption("custom");
    await page
      .getByLabel("Opening image input")
      .selectOption({ label: "rider.jpg" });
    const prompt = page.getByLabel("Render prompt", { exact: true });
    await prompt.fill("Ride home");
    const mark = page.getByLabel("Include shot 1 in batch");
    await mark.check();
    await button("Manage images").click();
    await upload.setInputFiles("examples/cyclist/approach.jpg");
    await expect(page.getByLabel("Reference name")).toHaveValue("approach.jpg");
    await expect(button("Use as opening image")).toBeVisible();
    await button("Use as opening image").click();
    await expect(button("Manage images")).toBeFocused();
    await expect(mark).toBeChecked();
    await expect(prompt).toHaveValue("Ride home");
    const inspector = page.getByLabel("Storyboard inspector");
    await expect(
      inspector.getByText("Opening image · approach.jpg", { exact: true }),
    ).toBeVisible();
    const thumbnail = page
      .getByRole("button", { pressed: true, name: /Ride home/ })
      .getByRole("img", { name: "approach.jpg" });
    await expect(thumbnail).toBeInViewport({ ratio: 1 });
    await expect(page.getByLabel("Edit settings for")).toHaveValue("shot");
    await expect(page.getByLabel("Reference overrides")).toHaveValue("custom");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await page.reload();
    await expect(thumbnail).toBeVisible();
    await generateFilm(page);
    await button("Storyboard").click();
    const player = page.getByLabel("Selected shot preview");
    await expect(player).toBeVisible({ timeout: 30000 });
    await button("View reference").click();
    const preview = page.getByLabel("Preview of shot 1");
    await expect(
      preview.getByRole("img", { name: "approach.jpg" }),
    ).toBeInViewport({ ratio: 1 });
    await button("Play selected shot").click();
    await expect(player).toBeInViewport({ ratio: 1 });
    await button("Lock shot").click();
    await button("Manage images").click();
    await button("rider.jpg").click();
    await expect(button("Use as opening image")).toBeDisabled();
    await button("Close images").click();
    await page.route("**/images/*", (route) => route.fulfill({ status: 404 }));
    await button("View reference").click();
    await expect(preview).toContainText("Reference unavailable");
    await button("Play selected shot").click();
    await expect(player).toBeVisible();
    await page.unroute("**/images/*");
    const retry = page.waitForResponse("**/images/*");
    await button("View reference").click();
    expect((await retry).ok()).toBe(true);
    await expect
      .poll(() =>
        preview
          .getByRole("img", { name: "approach.jpg" })
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
