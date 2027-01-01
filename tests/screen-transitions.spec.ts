import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { plan, test, beats } from "./planning-fixture.ts";
import { footage } from "./footage.ts";
import { generateFilm } from "./studio.ts";

for (const kind of [
  "exchange",
  "reverse-scene",
  "reverse-shot",
  "ambiguous",
  "unexplained",
])
  test(`screen order through ${kind}`, async ({ page, studio }) => {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const endpoint = `/api/projects/${new URL(page.url()).searchParams.get("project")}`;
    const api = new URL(endpoint, page.url()).href;
    const board = await (await page.request.get(`${api}/storyboard`)).json();
    const cast = await Promise.all(
      ["Alice", "Bob"].map(async (name, i) => {
        const file = i ? "approach.jpg" : "rider.jpg";
        const image = await page.request.post(`${api}/images?name=${file}`, {
          data: await readFile(`examples/cyclist/${file}`),
        });
        await expect(image).toBeOK();
        const { id } = await image.json();
        return {
          id: `person${i}`,
          name,
          appearance: "",
          costume: "",
          defaultPortraitId: id,
          portraitIds: [id],
          file,
        };
      }),
    );
    await expect(
      await page.request.post(`${api}/storyboard`, {
        data: { ...board, cast },
      }),
    ).toBeOK();
    await page.reload();
    await button("Storyboard").click();
    const exchange = kind === "exchange";
    const reason = "Show both reactions from the doorway";
    const outline = [
      "Conversation begins",
      exchange ? "They change places" : "The pair pause",
      "Conversation continues",
      "Conversation ends",
    ].map((action, i) => ({
      ...beats[0],
      action,
      duration: 5,
      faceToFace: true,
      screenTransition:
        i === 1 && kind !== "unexplained"
          ? {
              kind: kind === "ambiguous" ? "reverse-scene" : kind,
              reason: kind === "ambiguous" ? "" : reason,
            }
          : null,
      pictures: cast.map((m) => ({
        role: "Character",
        subject: m.file,
        details: m.name,
      })),
      cast: cast.map((m) => ({
        memberId: m.id,
        position:
          kind === "unexplained" && i === 1 && m.name === "Alice"
            ? "screen right"
            : "",
      })),
    }));
    studio.reply = (r) => plan(r, outline);
    await button("Plan from a brief").click();
    await page
      .getByLabel("Scenario")
      .fill(
        exchange
          ? "Alice talks to Bob. They change places and resume talking."
          : `Alice talks to Bob. Reverse the camera angle ${kind === "reverse-shot" ? "for one shot" : "for the rest of the scene"} to show both reactions from the doorway.`,
      );
    await page.getByText("Planning options", { exact: true }).click();
    await button("Plan timed beats").click();
    await button("Use this plan").click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      "Saved revision 2",
    );
    if (kind === "ambiguous" || kind === "unexplained") {
      await page.reload();
      await expect(page.getByLabel("Workflow check")).toContainText(
        kind === "unexplained"
          ? /shot 2.*screen order/i
          : /shot 2.*camera reversal/i,
      );
      const saved = await (await page.request.get(`${api}/storyboard`)).json();
      expect(saved.shots[2].blocking.start).toEqual(["person0", "person1"]);
      return;
    }
    await page
      .getByRole("button", { name: /3\. Conversation continues/ })
      .click();
    await button("Lock shot").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      "Saved revision 3",
    );
    await page.reload();
    if (!exchange) {
      const saved = await (await page.request.get(`${api}/storyboard`)).json();
      expect(saved.shots[1].blocking.reverse).toEqual({
        reason,
        scope: kind === "reverse-shot" ? "shot" : "scene",
      });
    }
    const clip = footage("green", 5, true);
    const { generator } = studio;
    for (const i of [1, 2, 3, 4]) generator.outputOverrides.set(i, clip);
    generator.release();
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(4);
    for (const [i, graph] of generator.submissions.entries()) {
      const prompt = String(graph["136"].inputs.prompt);
      if (i === 1 && exchange) {
        expect(prompt).toMatch(
          /Alice, [^.]*screen left[^.]*cross[^.]*screen right/i,
        );
        expect(prompt).toMatch(
          /Bob, [^.]*screen right[^.]*cross[^.]*screen left/i,
        );
      } else {
        const reversed = i === 1 || (i > 1 && kind !== "reverse-shot");
        expect(prompt).toMatch(
          reversed ? /Alice, [^.]*screen right/i : /Alice, [^.]*screen left/i,
        );
        expect(prompt).toMatch(
          reversed ? /Bob, [^.]*screen left/i : /Bob, [^.]*screen right/i,
        );
        expect(prompt).not.toMatch(/cross|change places/i);
      }
    }
  });
