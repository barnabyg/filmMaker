import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { openStandaloneTestRender, startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";

test("reordering same-named character and setting images preserves prompt meaning and binds both originals", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Workshop");
    await page.getByRole("button", { name: "Create project" }).click();
    await openStandaloneTestRender(page);
    const workflow = page.getByLabel("Workflow", { exact: true });
    await expect(workflow.locator('option[value="h3-ref2va@1"]')).toHaveCount(
      1,
    );
    await expect(workflow).toHaveValue("h3-ref2va@1");
    const render = page.getByRole("button", { name: "Render test take" });
    await expect(render).toBeDisabled();
    const bytes = (color: string) =>
      execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          `color=${color}:size=32x32`,
          "-frames:v",
          "1",
          "-c:v",
          "png",
          "-f",
          "image2pipe",
          "-",
        ],
        { timeout: 60000 },
      );
    const cyclist = bytes("red"),
      interior = bytes("blue");
    const endpoint =
      studio.url +
      "/api/projects/" +
      new URL(page.url()).searchParams.get("project");
    const cast = [];
    for (const [name, buffer] of [
      ["Cyclist", cyclist],
      ["Bob", bytes("green")],
    ] as const) {
      const image = await (
        await page.request.post(`${endpoint}/images?name=reference.png`, {
          data: buffer,
        })
      ).json();
      cast.push({
        id: name,
        name,
        appearance: "",
        costume: "",
        portraitIds: [image.id],
        defaultPortraitId: image.id,
      });
    }
    const board = await (
      await page.request.get(`${endpoint}/storyboard`)
    ).json();
    await expect(
      await page.request.post(`${endpoint}/storyboard`, {
        data: { ...board, cast },
      }),
    ).toBeOK();
    const invalid = await page.request.post(`${endpoint}/takes`, {
      data: {
        prompt: "Portrait.",
        seed: 1,
        profile: "h3-ref2va@1",
        settings: { width: 640, height: 352, frames: 243, fps: 24 },
        references: [{ role: "Character", imageId: cast[0].defaultPortraitId }],
      },
    });
    expect(invalid.status()).toBe(400);
    expect(await invalid.text()).toMatch(/Cast/);
    await page.reload();
    await openStandaloneTestRender(page);
    await page.getByLabel("Import setting image").setInputFiles({
      name: "reference.png",
      mimeType: "image/png",
      buffer: interior,
    });
    await expect(
      page.getByRole("img", { name: "Selected setting image" }),
    ).toBeVisible();
    const prompt = page.getByRole("textbox", {
      name: "Shot prompt",
      exact: true,
    });
    const character = page.getByLabel("Cast member", { exact: true });
    const selected = "Cyclist";
    await character.selectOption(selected);
    await character.selectOption("");
    await prompt.fill("She walks into <Picture 1>.");
    await render.click();
    await expect(page.getByRole("alert")).toContainText("“She” needs context");
    expect(generator.submissions).toHaveLength(0);
    await prompt.fill("Pan through <Picture 1>.");
    await expect(page.getByText("<Picture 1> · Setting")).toBeVisible();
    await expect(render).toBeEnabled();
    await prompt.fill("Pan through <Picture 2>.");
    await expect(render).toBeDisabled();
    await character.selectOption(selected);
    await prompt.fill("Unknown <Picture 3>");
    await expect(
      page.getByText("Replace <Picture 3> with <Picture 1> or <Picture 2>."),
    ).toBeVisible();
    await expect(render).toBeDisabled();
    await prompt.fill(
      "She enters the room in <Picture 2> wearing the outfit in <Picture 1>.",
    );
    await page.getByRole("button", { name: "Swap picture order" }).click();
    await expect(prompt).toHaveValue(
      "She enters the room in <Picture 1> wearing the outfit in <Picture 2>.",
    );
    generator.faults.holdResponse = true;
    await render.click();
    const status = page.getByRole("status", { name: "Studio status" });
    await expect(status).toContainText("Generating video");
    await expect(status).toContainText("MiniMax H3");
    generator.release();
    await expect(
      page.getByRole("button", { name: "Take 1 · ready" }),
    ).toBeVisible({ timeout: 20000 });
    const graph = generator.submissions[0];
    expect(graph["136"].inputs.prompt).toBe(await prompt.inputValue());
    for (const [index, original] of [interior, cyclist].entries()) {
      const [loader] = graph["136"].inputs[`ref_images.ref_image_${index}`] as [
        string,
        number,
      ];
      expect(generator.inputs.get(String(graph[loader].inputs.image))).toEqual(
        original,
      );
    }
    await expect(page.getByText(/video \+ audio/)).toBeVisible();
    await page
      .getByLabel("Generated length", { exact: true })
      .selectOption("15");
    const size = page
      .getByRole("form", { name: "Test take settings" })
      .getByRole("combobox", { name: /Test render size/ });
    const other = page.getByLabel("Second cast member", { exact: true });
    await other.selectOption(selected);
    await expect(render).toBeDisabled();
    await other.selectOption("Bob");
    await prompt.fill(
      "In <Picture 1>, Bob from <Picture 2> waves to the cyclist from <Picture 3>.",
    );
    await size.selectOption("portrait-large");
    await expect(size).toHaveAccessibleDescription(/ComfyUI memory management/);
    await render.click();
    await expect(
      page.getByRole("button", { name: "Take 2 · ready" }),
    ).toBeVisible({ timeout: 20000 });
    expect(generator.submissions[1]["136"].inputs.length).toBe(362);
    expect(generator.submissions[1]["136"].inputs).toMatchObject({
      width: 576,
      height: 1024,
    });
    await page.reload();
    await openStandaloneTestRender(page);
    await expect(page.getByText(/<Picture 1> · Setting/)).toBeVisible();
    await expect(page.getByText(/<Picture 2> · Character/)).toBeVisible();
    await expect(page.getByText(/<Picture 3> · Character/)).toBeVisible();
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});
