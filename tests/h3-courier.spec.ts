import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { test, beats, plan } from "./planning-fixture.ts";
import { generateFilm } from "./studio.ts";
import { playFilm } from "./cyclist.ts";
import { footage } from "./footage.ts";

const watchmaker = {
  subject: "Watchmaker",
  role: "Character",
  details: "Weathered hands and a leather apron",
};
const box = {
  subject: "Red box",
  role: "Setting",
  details: "Closed lid with a brass latch",
};
for (const scenario of [
  "conflicting prose",
  "reversed order",
  "omitted portrait",
]) {
  const omitted = scenario === "omitted portrait";
  const outline = [
    {
      action: "The courier hands the red box to the watchmaker",
      pictures: [watchmaker, box],
    },
    {
      action:
        "The courier leaves empty-handed while the watchmaker keeps the box",
      pictures: omitted ? [box] : [box, watchmaker],
    },
  ].map((beat) => ({ ...beats[0], scene: "Workshop", ...beat }));

  test(`H3 courier preserves ordered pictures and ${scenario} through submission`, async ({
    page,
    studio,
  }) => {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const details =
      scenario === "conflicting prose"
        ? [
            "<Subject 1> has a closed lid. <Subject 2> has weathered hands.",
            "<Subject 1> holds the box beside <Subject 2>.",
          ]
        : [
            "The courier releases <Subject 2> into the hands of <Subject 1>.",
            omitted
              ? "The watchmaker holds <Subject 1>."
              : "<Subject 1> stays in the hands of <Subject 2>.",
          ];
    const assignments: unknown[] = [];
    studio.reply = (request) => {
      const result = plan(request, outline);
      if (!result.shots)
        return {
          ...result,
          ...(request.stage === "outline" && {
            facts: "The watchmaker keeps the red box after the transfer.",
          }),
        };
      for (const [i, shot] of result.shots.entries()) {
        const index = outline.findIndex((b) => b.action === shot.action);
        assignments[index] = request.beats[i].references;
        shot.subjects = "Courier and watchmaker";
        shot.continuity = "The watchmaker keeps the red box.";
        shot.prompt.description = `${shot.action}. ${details[index]}`;
      }
      return result;
    };
    // Distinguish the prop upload from the fixture generator's portrait.
    await button("Manage images").click();
    const file = "examples/cyclist/signal-box.jpg";
    await page.getByLabel("Import reference").setInputFiles(file);
    await expect(page.getByLabel("Reference name")).toHaveValue(
      "signal-box.jpg",
    );
    await page.getByLabel("Reference name").fill(box.subject);
    await page.getByLabel("Reference category").selectOption("Prop");
    await page.getByLabel("Persistent details").fill(box.details);
    await button("Close images").click();
    await button("Plan from a brief").click();
    await page
      .getByLabel("Scenario")
      .fill(outline.map((b) => b.action).join(". "));
    await page.getByText("Planning options", { exact: true }).click();
    await page.getByLabel("Create missing references with Wan").check();
    await button("Plan timed beats").click();
    await expect(button("Use this plan")).toBeVisible({ timeout: 30000 });
    await button("Use this plan").click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      "Saved revision",
    );
    await page.reload();
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    const saved: string[] = [];
    for (const [i, beat] of outline.entries()) {
      await page
        .getByRole("button", { name: new RegExp(`^${i + 1}\\. Workshop`) })
        .click();
      const prompt = await page
        .getByLabel("Render prompt", { exact: true })
        .inputValue();
      saved.push(prompt);
      for (const [j, picture] of beat.pictures.entries())
        expect(prompt).toContain(
          `<Subject ${j + 1}> is ${picture.subject} in <Picture ${j + 1}>.`,
        );
      expect(prompt).toContain(`${beat.action}. ${details[i]}`);
    }
    const { generator } = studio;
    expect(generator.submissions).toHaveLength(1);
    generator.outputOverrides.set(2, footage("blue", 10, true));
    generator.outputOverrides.set(3, footage("red", 10, true));
    await generateFilm(page);
    await playFilm(page);
    const prop = await readFile(file);
    const pictures = generator.submissions.slice(1).map((graph, i) => {
      expect(graph["136"].inputs.prompt).toBe(saved[i]);
      if (omitted && i === 1) {
        expect(graph["139"]).toBeUndefined();
        expect(graph["136"].inputs["ref_images.ref_image_1"]).toBeUndefined();
        expect(saved[i]).not.toContain("<Subject 2>");
      }
      return ["137", "139"]
        .slice(0, outline[i].pictures.length)
        .map((node, j) => {
          expect(graph["136"].inputs[`ref_images.ref_image_${j}`]).toEqual([
            node,
            0,
          ]);
          return generator.inputs.get(String(graph[node].inputs.image));
        });
    });
    const portrait = pictures[0][0];
    expect(portrait).toBeDefined();
    expect(portrait).not.toEqual(prop);
    expect(pictures).toEqual([
      [portrait, prop],
      omitted ? [prop] : [prop, portrait],
    ]);
    expect(assignments).toEqual(
      outline.map((beat) =>
        beat.pictures.map(({ role, subject }, i) => ({
          role,
          imageId: role === "Setting" ? "ref1" : "ref2",
          name: subject,
          label: `<Subject ${i + 1}>`,
        })),
      ),
    );
  });
}
