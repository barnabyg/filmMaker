import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";
import { desktopSetups } from "./desktop.ts";

test("remove an accidental image from the library and planning across reloads", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Remove image");
    await button("Create project").click();
    await button("Choose images").click();
    await page
      .getByLabel("Import reference")
      .setInputFiles(["examples/cast/alice.png", "examples/cast/bob.png"]);
    await button("bob.png").click();
    await page.getByLabel("Reference name").fill("Wrong image");
    await button("Close images").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await button("Choose images").click();
    await button("Wrong image").click();
    page.once("dialog", (d) => d.dismiss());
    await button("Remove film image").click();
    await expect(button("Wrong image")).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await button("Remove film image").click();
    await expect(button("Wrong image")).toHaveCount(0);
    await expect(button("alice.png")).toHaveAttribute("aria-pressed", "true");
    await button("Close images").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await page.reload();
    await button("Choose images").click();
    await expect(button("alice.png")).toBeVisible();
    await expect(button("Wrong image")).toHaveCount(0);
    await expect(button("bob.png")).toHaveCount(0);
    const project = new URL(page.url()).searchParams.get("project");
    const board = await (
      await page.request.get(`${studio.url}/api/projects/${project}/storyboard`)
    ).json();
    expect(board.planningImageIds).toHaveLength(1);
    expect(board.library).toEqual({});
  } finally {
    await studio.stop();
  }
});

test("retry only the missing setting after the second still fails", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    generator.faults.rejectSetting = true;
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Retry");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button("Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await button("Cast").click();
    await button("New Character").click();
    await page.getByLabel("Character name").fill("Character   reference.png");
    await button("Save Character").click();
    await expect(button("Edit Character   reference.png")).toBeVisible();
    await button("Close Cast").click();
    await button("Plan from a brief").click();
    await page.getByLabel("Scenario").fill("A rider arrives at the station.");
    await button("Create missing references").click();
    const quality = page.getByLabel("Reference image quality");
    await expect(quality).toHaveValue("medium");
    await quality.selectOption("low");
    await page
      .getByLabel("Character image prompt")
      .fill("Rider with white helmet");
    await page.getByLabel("Setting image prompt").fill("An empty station");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(1920);
    generator.faults.holdResponse = true;
    await button("Generate 2 images").click();
    const status = page.getByRole("status", { name: "Studio status" });
    await expect(status).toContainText(
      "Generating reference image · Character",
    );
    await expect(status).toContainText("Wan 2.2 · Image");
    await expect(status).toBeInViewport({ ratio: 1 });
    generator.release();
    await expect(
      page.getByRole("alert").filter({ hasText: "Setting generation failed" }),
    ).toBeVisible({ timeout: 30000 });
    await expect(status).toContainText("Idle");
    expect(generator.gpuEvents.slice(-2)).toEqual(["free", "released"]);
    await expect(page.getByLabel("Character image prompt")).toHaveCount(0);
    await expect(page.getByLabel("Setting image prompt")).toHaveValue(
      "An empty station",
    );
    generator.faults.rejectSetting = false;
    await expect(quality).toHaveValue("low");
    await button("Generate 1 image").click();
    await expect(page.getByText("References ready for MiniMax H3")).toBeVisible(
      { timeout: 30000 },
    );
    await button("Cast").click();
    await expect(button("Edit Character reference.png 2")).toBeVisible();
    expect(generator.submissions).toHaveLength(2);
    for (const graph of generator.submissions)
      expect(graph["107"].inputs).toMatchObject({ width: 640, height: 368 });
    expect(generator.submissions[1]["5"].inputs.text).toBe("An empty station");
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});

for (const imported of [false, true]) {
  test(`create ${imported ? "one missing reference" : "both references"} without switching the H3 project`, async ({
    page,
  }, info) => {
    const generator = await startGenerator(info.outputPath("backend"));
    const requests: { role: string; content: string }[][] = [];
    const planner = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      requests.push(JSON.parse(body).messages);
      const content = JSON.stringify(
        requests.length > 1
          ? { Character: "Duplicate", Setting: "Duplicate" }
          : {
              Character: "Watercolour portrait of a cyclist",
              ...(!imported && { Setting: "Empty signal box in watercolour" }),
            },
      );
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
    planner.listen(0, "127.0.0.1");
    await once(planner, "listening");
    const address = planner.address();
    if (!address || typeof address === "string")
      throw Error("Missing planner port");
    const studio = await startStudio(
      info.outputPath("library"),
      generator.url,
      {
        FILMMAKER_PLANNER_BASE_URL: `http://127.0.0.1:${address.port}/v1`,
        FILMMAKER_PLANNER_API_KEY: "",
      },
    );
    try {
      const { screen } = desktopSetups[0];
      await page.setViewportSize(screen);
      await page.goto(studio.url);
      await page.getByLabel("Project name").fill("Signal box");
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await button("Create project").click();
      await page
        .getByRole("button", { name: "Storyboard", exact: true })
        .click();
      await expect(page.getByLabel("Project workflow")).toHaveValue(
        "h3-ref2va@1",
      );
      const project = `${studio.url}/api/projects/${new URL(page.url()).searchParams.get("project")}`;
      if (imported) {
        await button("Manage images").click();
        await page
          .getByLabel("Import reference")
          .setInputFiles("examples/cyclist/signal-box.jpg");
        await expect(button("signal-box.jpg")).toBeVisible();
        await page.getByLabel("Reference category").selectOption("Prop");
        await button("Close images").click();
      }
      await button("Plan from a brief").click();
      await page
        .getByLabel("Scenario")
        .fill("A cyclist approaches a signal box.");
      await page.getByLabel("Visual style").fill("Watercolour");
      const plan = button("Plan shots");
      const position = await plan.boundingBox();
      await expect(plan).toBeInViewport({ ratio: 1 });
      await button("Create missing references").click();
      const quality = page.getByLabel("Reference image quality");
      await expect(quality).toHaveValue("medium");
      if (!imported) {
        const invalid = await page.request.post(
          `${project}/storyboard/references`,
          {
            data: { Character: "Rider", Setting: "Station", quality: "ultra" },
          },
        );
        expect(await invalid.text()).toContain("Choose low, medium or high");
        await quality.selectOption("high");
      }
      if (imported) {
        await expect(
          page.getByText("Using signal-box.jpg as Setting."),
        ).toBeVisible();
        await expect(page.getByLabel("Setting image prompt")).toHaveCount(0);
      }
      const prompt = page.getByLabel("Character image prompt");
      await expect(prompt).toHaveValue("");
      expect(requests).toHaveLength(0);
      await button("Draft image prompts").click();
      await expect(prompt).toHaveValue("Watercolour portrait of a cyclist");
      expect(await plan.boundingBox()).toEqual(position);
      await expect(page.getByLabel("Scenario")).toBeInViewport({ ratio: 1 });
      await expect(prompt).toBeInViewport({ ratio: 1 });
      expect((await prompt.boundingBox())?.x).toBeGreaterThan(screen.width / 2);
      if (!imported) {
        const setting = page.getByLabel("Setting image prompt");
        expect((await setting.boundingBox())?.y).toBe(
          (await prompt.boundingBox())?.y,
        );
      }
      expect(requests).toHaveLength(1);
      expect(JSON.parse(requests[0][1].content)).toEqual({
        scenario: "A cyclist approaches a signal box.",
        style: "Watercolour",
      });
      expect(requests[0][0].content).toContain("Character:");
      if (imported) expect(requests[0][0].content).not.toContain("Setting:");
      else
        await expect(page.getByLabel("Setting image prompt")).toHaveValue(
          "Empty signal box in watercolour",
        );
      // In a maximised browser the reference pane may scroll independently.
      for (const { windowed } of desktopSetups) {
        await page.setViewportSize(windowed);
        await button("Replace prompts with planner drafts").press("Tab");
        await expect(prompt).toBeFocused();
        await expect(prompt).toBeInViewport({ ratio: 1 });
        if (!imported) {
          await page.keyboard.press("Tab");
          const setting = page.getByLabel("Setting image prompt");
          await expect(setting).toBeFocused();
          await expect(setting).toBeInViewport({ ratio: 1 });
        }
        await expect(plan).toBeInViewport({ ratio: 1 });
      }
      await page.setViewportSize(screen);
      await prompt.fill("A rider in a yellow raincoat");
      if (!imported) {
        await button("Replace prompts with planner drafts").click();
        await expect(
          page.getByText(/distinct prompt for each image/),
        ).toBeVisible();
        await expect(prompt).toHaveValue("A rider in a yellow raincoat");
      }
      expect(generator.submissions).toHaveLength(0);
      const generate = button(
        imported ? "Generate 1 image" : "Generate 2 images",
      );
      await quality.press("Tab");
      await expect(generate).toBeFocused();
      await expect(generate).toBeInViewport({ ratio: 1 });
      if (imported) {
        generator.faults.missingNode = "SaveImage";
        await generate.click();
        await expect(page.getByText(/ComfyUI node unavailable/)).toBeVisible();
        expect(generator.gpuEvents).toEqual([]);
        generator.faults.missingNode = "";
        generator.faults.busyQueue = true;
        await generate.click();
        await expect(page.getByText(/ComfyUI is busy/)).toBeVisible();
        expect(generator.gpuEvents).toEqual([]);
        generator.faults.busyQueue = false;
      }
      generator.faults.holdResponse = true;
      await generate.click();
      await expect
        .poll(() => generator.submissions.length, { timeout: 30000 })
        .toBe(1);
      await expect(button("Plan shots")).toBeDisabled();
      const concurrent = await page.request.post(
        `${project}/storyboard/references`,
        {
          data: imported
            ? { Character: "Another" }
            : { Character: "Another", Setting: "Somewhere" },
        },
      );
      expect(await concurrent.text()).toContain("Wait for rendering");
      generator.release();
      await expect(
        page.getByText("References ready for MiniMax H3"),
      ).toBeVisible({ timeout: 30000 });
      await expect(plan).toBeEnabled();
      expect(await plan.boundingBox()).toEqual(position);
      for (const role of ["Character", "Setting"])
        await expect(page.getByAltText(`${role} reference`)).toBeInViewport({
          ratio: 1,
        });
      expect(generator.gpuEvents).toEqual([
        "free",
        "released",
        "submit",
        ...(imported ? [] : ["submit"]),
        "free",
        "released",
      ]);
      expect(generator.submissions[0]["5"].inputs.text).toBe(
        "A rider in a yellow raincoat",
      );
      for (const graph of generator.submissions) {
        expect(graph["107"].inputs).toMatchObject(
          imported ? { width: 960, height: 544 } : { width: 1280, height: 720 },
        );
        expect(graph["110"].inputs).toMatchObject({
          steps: 20,
          start_at_step: 0,
          end_at_step: 10,
        });
        expect(graph["111"].inputs).toMatchObject({
          steps: 20,
          start_at_step: 10,
          end_at_step: 20,
          noise_seed: graph["110"].inputs.noise_seed,
        });
        expect(graph["113"].class_type).toBe("SaveImage");
        expect(graph["107"].inputs.length).toBe(1);
        expect(graph["14"]).toBeUndefined();
        expect(graph["101"].inputs.unet_name).toContain("Wan2_2-T2V");
      }
      await button("Storyboard").click();
      await expect(page.getByLabel("Project workflow")).toHaveValue(
        "h3-ref2va@1",
      );
      await button("Save storyboard").click();
      await expect(page.getByLabel("Storyboard status")).toHaveText(
        /Saved revision 1/,
      );
      const board = await (
        await page.request.get(`${project}/storyboard`)
      ).json();
      const images = await (await page.request.get(`${project}/images`)).json();
      expect(images).toHaveLength(2);
      expect(board.library[images[imported ? 1 : 0].id].details).toBe(
        "A rider in a yellow raincoat",
      );
      expect(board.cast).toMatchObject([
        { defaultPortraitId: images[imported ? 1 : 0].id },
      ]);
      expect(board.defaults.references).toEqual([
        { role: "Setting", imageId: images[imported ? 0 : 1].id },
      ]);
      await page.reload();
      await button("Film images").click();
      await expect(button("Character reference.png")).toHaveCount(0);
      await expect(button("Setting reference.png")).toHaveCount(0);
    } finally {
      planner.close();
      generator.release();
      await studio.stop();
      await generator.stop();
    }
  });
}
