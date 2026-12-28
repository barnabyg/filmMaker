import { readFileSync } from "node:fs";
import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { startStudio, generateFilm } from "./studio.ts";
import { startGenerator } from "./generator.ts";
import { blankShot } from "../shared/storyboard.ts";

test("a ship cutaway repairs a generic H3 prompt and renders only the sea reference", async ({
  page,
}, info) => {
  const action = "Side view of a pirate ship speeding through a vast ocean.";
  const problems: string[] = [];
  const planner = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const context = JSON.parse(JSON.parse(body).messages[1].content);
    if (context.repair) problems.push(context.repair.problem);
    const shot = {
      ...blankShot(),
      action,
      subjects: "Ship and ocean",
      duration: 5,
      profile: "h3-ref2va@1",
      inputs: context.repair
        ? null
        : {
            references: [
              { role: "Character", imageId: "ref1" },
              { role: "Setting", imageId: "ref2" },
            ],
          },
      prompt: context.repair
        ? {
            references: [
              {
                role: "Setting",
                imageId: "ref2",
                description: "the open ocean",
                retention: "partially_preserved",
                preserve: "Keep the blue swell and add the ship.",
              },
            ],
            summary: "A ship crosses <Subject 1>.",
            style: "Realistic daylight.",
            description:
              "[Shot 1] Track alongside the wooden hull as it cuts through <Subject 1>.",
            soundscape: "Wind and breaking waves.",
            music: "None.",
          }
        : `Character from <Picture 1>, Setting from <Picture 2>. ${action}`,
    };
    res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ shots: [shot] }) } }],
      }),
    );
  });
  planner.listen(0, "127.0.0.1");
  await once(planner, "listening");
  const addr = planner.address();
  if (!addr || typeof addr === "string") throw Error("No planner address");
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url, {
    FILMMAKER_PLANNER_BASE_URL: `http://127.0.0.1:${addr.port}/v1`,
  });
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Voyage");
    await button("Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await button("Open library").click();
    for (const [name, file] of [
      ["captain.jpg", "rider.jpg"],
      ["ocean.jpg", "signal-box.jpg"],
    ]) {
      await page
        .getByLabel("Import reference")
        .setInputFiles(`examples/cyclist/${file}`);
      await expect(page.getByLabel("Reference name")).toHaveValue(file);
      await page.getByLabel("Reference name").fill(name);
    }
    await page.getByLabel("Reference category").selectOption("Location");
    await button("Close library").click();
    await button("Plan from a brief").click();
    await page.getByLabel("Scenario").fill(action);
    const planned = page.waitForResponse((r) =>
      r.url().endsWith("/storyboard/plan"),
    );
    await button("Plan shots").click();
    const result = await planned;
    expect(await result.json()).toMatchObject({
      shots: [{ inputs: { references: [{ role: "Setting" }] } }],
    });
    expect(problems).toHaveLength(1);
    await button("Apply proposal").click();
    const prompt = await page
      .getByLabel("Render prompt", { exact: true })
      .inputValue();
    expect(prompt).toMatch(
      /^subject_definitions:\s*<Subject 1> is the open ocean in <Picture 1>\.[\s\S]*summary: \[reference generation\][\s\S]*retention_analysis:[\s\S]*partially_preserved - Keep the blue swell[\s\S]*detailed_description:\s*Realistic daylight\.\s*\[Shot 1\] Track[\s\S]*overall_soundscape: Wind and breaking waves\.\s*non_diegetic_music: None\.$/,
    );
    expect(prompt).not.toMatch(/Character|Picture 2|captain/i);
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      /Saved revision 1/,
    );
    await generateFilm(page);
    await expect.poll(() => generator.submissions.length).toBe(1);
    const graph = generator.submissions[0];
    expect(graph["136"].inputs.prompt).toBe(prompt);
    expect(graph["136"].inputs["ref_images.ref_image_0"]).toEqual(["137", 0]);
    expect(graph["136"].inputs["ref_images.ref_image_1"]).toBeUndefined();
    expect(graph["139"]).toBeUndefined();
    expect(generator.inputs.get(String(graph["137"].inputs.image))).toEqual(
      readFileSync("examples/cyclist/signal-box.jpg"),
    );
  } finally {
    planner.close();
    await studio.stop();
    await generator.stop();
  }
});
