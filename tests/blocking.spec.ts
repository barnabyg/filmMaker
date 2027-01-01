import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { plan, test, beats } from "./planning-fixture.ts";
import { footage } from "./footage.ts";
import { generateFilm } from "./studio.ts";

for (const first of ["default", "fact"])
  test(`wide to medium using ${first}`, async ({ page, studio }) => {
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
    const outline = [
      "Wide conversation",
      "Medium conversation",
      "Wide reunion",
      "Medium reunion",
    ].map((action, i) => ({
      ...beats[0],
      action,
      duration: 5,
      newScene: i === 2,
      faceToFace: true,
      pictures: cast.map((m) => ({
        role: "Character",
        subject: m.file,
        details: m.name,
      })),
      cast: cast.map(({ id }, j) => ({
        memberId: id,
        position: first === "default" && i === 2 ? (j ? "left" : "right") : "",
        principal: j === 1,
      })),
    }));
    studio.reply = (r) => {
      const reply = plan(r, outline);
      if (first === "fact" && reply.beats)
        return {
          ...reply,
          beats: reply.beats.map((beat, i) => ({
            ...beat,
            state: i
              ? []
              : [
                  {
                    subject: "Alice",
                    attribute: "screen position",
                    start: "right",
                    change: "",
                    end: "",
                    reason: "",
                  },
                ],
          })),
        };
      for (const shot of reply.shots ?? [])
        shot.framing = shot.action.split(" ")[0];
      return reply;
    };
    await button("Plan from a brief").click();
    await page
      .getByLabel("Scenario")
      .fill(
        first === "fact"
          ? "Alice on the right talks with Bob. A new scene follows."
          : "Alice and Bob talk face to face. Later they meet again with Bob on the left.",
      );
    await page.getByText("Planning options", { exact: true }).click();
    await button("Plan timed beats").click();
    await button("Use this plan").click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      "Saved revision 2",
    );
    await page.reload();
    await page.getByRole("button", { name: /2\. Medium conversation/ }).click();
    await page.getByText("Continuity facts", { exact: true }).click();
    await expect(
      page.getByText(
        first === "fact"
          ? /Inherited.*Bob.*left.*Alice.*right/i
          : /Inherited.*Alice.*left.*Bob.*right/i,
      ),
    ).toBeVisible();
    await button("Reverse input order").click();
    await button("Cast").click();
    await button("Edit Alice").click();
    await page.getByRole("dialog").getByLabel("Name").fill("Ally");
    await button("Apply changes").click();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      "Saved revision 3",
    );
    studio.environment.FILMMAKER_PLANNER_BASE_URL = "http://127.0.0.1:1/v1";
    await studio.restart();
    const clip = footage("green", 5, true);
    const { generator } = studio;
    for (const i of [1, 2, 3, 4]) generator.outputOverrides.set(i, clip);
    generator.release();
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(4);
    const takes = await (
      await page.request.get(new URL(`${endpoint}/takes`, page.url()).href)
    ).json();
    for (const [i, graph] of generator.submissions.entries()) {
      const prompt = String(graph["136"].inputs.prompt);
      const slot = i === 1 ? 2 : 1;
      const sides =
        first === "default"
          ? ["left", "left", "right", "right"]
          : ["right", "right", "left", "left"];
      const side = sides[i];
      expect(prompt).toContain(i % 2 ? "Medium" : "Wide");
      expect(prompt).toMatch(
        new RegExp(
          `Ally, <Subject ${slot}> in <Picture ${slot}>[^.]*${side}`,
          "i",
        ),
      );
      expect(prompt).toMatch(
        new RegExp(
          `Bob, <Subject ${3 - slot}>[^.]*${side === "left" ? "right" : "left"}`,
          "i",
        ),
      );
      expect(prompt).not.toMatch(/Alice screen position/i);
      expect(prompt.match(/screen (left|right)/gi)).toHaveLength(2);
      expect(takes).toContainEqual(
        expect.objectContaining({
          prompt,
          cast: expect.arrayContaining([
            expect.objectContaining({
              memberId: "person0",
              picture: slot - 1,
              position: expect.stringContaining(side),
            }),
          ]),
        }),
      );
    }
  });
