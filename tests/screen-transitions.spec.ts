import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { plan, test, beats } from "./planning-fixture.ts";
import { footage } from "./footage.ts";
import { generateFilm } from "./studio.ts";

for (const kind of [
  "exchange",
  "reorder",
  "replan",
  "single",
  "single boundary",
  "boundary",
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
    const setting =
      kind === "boundary"
        ? await (
            await page.request.post(new URL("/api/settings", api).href, {
              data: { name: "Pier" },
            })
          ).json()
        : undefined;
    const selection = setting
      ? await (
          await page.request.post(`${api}/settings`, { data: setting })
        ).json()
      : undefined;
    await expect(
      await page.request.post(`${api}/storyboard`, {
        data: {
          ...board,
          cast,
          filmSettings: selection ? [selection] : undefined,
        },
      }),
    ).toBeOK();
    await page.reload();
    await button("Storyboard").click();
    const exchange = kind === "exchange" || kind === "reorder";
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
      newScene: kind === "single boundary" && i === 1,
      settingId: selection?.id,
      screenTransition:
        i === 1 &&
        kind !== "unexplained" &&
        !kind.startsWith("single") &&
        kind !== "replan" &&
        !selection
          ? {
              kind: exchange
                ? "exchange"
                : kind === "ambiguous"
                  ? "reverse-scene"
                  : kind,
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
          kind === "boundary" && i === 2
            ? m.name === "Alice"
              ? "screen left"
              : "screen right"
            : kind === "unexplained" && i === 1 && m.name === "Alice"
              ? "screen right"
              : "",
      })),
    }));
    if (kind.startsWith("single")) {
      outline[1].pictures.pop();
      outline[1].cast.pop();
    }
    studio.reply = (r) => {
      const reply = plan(r, outline);
      if (kind !== "single" || !reply.beats) return reply;
      return {
        ...reply,
        beats: reply.beats.map((beat, i) =>
          i === 1
            ? {
                ...beat,
                state: [
                  {
                    subject: "Alice",
                    attribute: "screen side",
                    start: "right",
                    change: "",
                    end: "",
                    reason: "",
                  },
                ],
              }
            : i === 2
              ? {
                  ...beat,
                  state: [
                    {
                      subject: "Alice",
                      attribute: "coat",
                      start: "red",
                      change: "",
                      end: "",
                      reason: "",
                    },
                  ],
                }
              : beat,
        ),
      };
    };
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
    if (kind === "single") {
      await page.reload();
      await page.getByRole("button", { name: /2\. The pair pause/ }).click();
      expect(
        await page.getByLabel("Render prompt", { exact: true }).inputValue(),
      ).toMatch(/Alice screen side is right/i);
      const clip = footage("green", 5, true);
      const { generator } = studio;
      for (const i of [1, 2, 3, 4]) generator.outputOverrides.set(i, clip);
      generator.release();
      await generateFilm(page);
      await expect
        .poll(() => generator.submissions.length, { timeout: 60000 })
        .toBe(4);
      const returning = String(generator.submissions[2]["136"].inputs.prompt);
      expect(returning).toMatch(/Alice, [^.]*screen left/i);
      expect(returning).toContain("Alice coat is red");
      expect(returning).not.toMatch(/Alice screen side is right/i);
      return;
    }
    if (kind === "single boundary") {
      await page.getByRole("button", { name: /2\. The pair pause/ }).click();
      await page.getByText("Continuity facts", { exact: true }).click();
      const scene = page.getByLabel("Start a new scene");
      await expect(scene).toBeChecked();
      await scene.uncheck();
      await expect(
        page.getByText(/Inherited.*Alice.*left.*Bob.*right/i),
      ).toBeVisible();
      await button("Save storyboard").click();
      await expect(page.getByLabel("Storyboard status")).toContainText(
        "Saved revision 3",
      );
      await page.reload();
      const saved = await (await page.request.get(`${api}/storyboard`)).json();
      expect(saved.shots[1].newScene).toBeFalsy();
      expect(saved.shots[1].blocking.start).toEqual(["person0", "person1"]);
      return;
    }
    if (kind === "replan") {
      outline[1].screenTransition = { kind: "exchange", reason };
      await button("Create").click();
      await page.getByText("Planning options", { exact: true }).click();
      await button("Plan timed beats").click();
      await button("Use this plan").click();
      await expect(page.getByLabel("Storyboard status")).toContainText(
        "Saved revision 3",
      );
      const saved = await (await page.request.get(`${api}/storyboard`)).json();
      expect(saved.shots[1].blocking.end).toEqual(["person1", "person0"]);
      expect(saved.shots[2].blocking.start).toEqual(["person1", "person0"]);
      return;
    }
    if (selection) {
      const status = page.getByLabel("Workflow check");
      await page
        .getByRole("button", { name: /3\. Conversation continues/ })
        .click();
      await page.getByText("Continuity facts", { exact: true }).click();
      await page.getByLabel("Start a new scene").check();
      await page
        .getByLabel("Screen left", { exact: true })
        .selectOption("person1");
      await expect(page.getByLabel("Alice position")).toHaveValue("");
      await expect(page.getByLabel("Bob position")).toHaveValue("");
      await expect(status).toContainText("Workflow ready");
      await button("Save storyboard").click();
      await expect(page.getByLabel("Storyboard status")).toContainText(
        "Saved revision 3",
      );
      await page.reload();
      const saved = await (await page.request.get(`${api}/storyboard`)).json();
      for (const [i, shot] of saved.shots.entries()) {
        expect(shot.settingId).toBe(selection.id);
        expect(shot.blocking.start[0]).toBe(i < 2 ? "person0" : "person1");
      }
      return;
    }
    if (kind === "ambiguous" || kind === "unexplained") {
      await page.reload();
      await expect(page.getByLabel("Workflow check")).toContainText(
        kind === "unexplained"
          ? /shot 2.*screen order/i
          : /shot 2.*camera reversal/i,
      );
      const saved = await (await page.request.get(`${api}/storyboard`)).json();
      expect(saved.shots[2].blocking.start).toEqual(["person0", "person1"]);
      await page.getByRole("button", { name: /2\. The pair pause/ }).click();
      await page.getByText("Continuity facts", { exact: true }).click();
      await page.getByLabel("Reason for camera reversal").fill(reason);
      await button("Reverse camera for one shot").click();
      await expect(page.getByLabel("Workflow check")).toContainText(
        "Workflow ready",
      );
      await button("Save storyboard").click();
      await expect(page.getByLabel("Storyboard status")).toContainText(
        "Saved revision 3",
      );
      await page.reload();
      await expect(page.getByLabel("Workflow check")).toContainText(
        "Workflow ready",
      );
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
    if (kind === "reorder") {
      await page.getByRole("button", { name: /2\. They change/ }).click();
      await button("Move down").click();
      await button("Save storyboard").click();
      await expect(page.getByLabel("Storyboard status")).toContainText(
        "Saved revision 4",
      );
      await page.reload();
      const status = page.getByLabel("Workflow check");
      await expect(status).toContainText(
        /shot 2.*shot 1.*Alice left.*Bob right.*Bob left.*Alice right/i,
      );
      expect(studio.generator.submissions).toHaveLength(0);
      await button("Render").click();
      await expect(button("Render final now")).toBeDisabled();
      await button("Storyboard").click();
      const prompt = page.getByLabel("Render prompt", { exact: true });
      await prompt.fill(`Low lens. ${await prompt.inputValue()}`);
      await page.getByText("Continuity facts", { exact: true }).click();
      await page
        .getByLabel("Screen left", { exact: true })
        .selectOption("person1");
      await expect(status).toContainText(/shot 1.*stale/i);
      const refresh = button("Update screen directions in prompt");
      await refresh.click();
      for (const id of ["person0", "person1"]) {
        await page.getByLabel("Screen left", { exact: true }).selectOption(id);
        await refresh.click();
      }
      await expect(prompt).toHaveValue(/^Low lens.*Alice, [^.]*screen right/s);
      await page.getByLabel("Alice position").fill("screen left");
      await expect(status).toContainText(/shot 1.*Alice.*right.*left/i);
      await page.getByLabel("Alice position").clear();
      await expect(status).toContainText("Workflow ready");
      await button("Save storyboard").click();
      await expect(page.getByLabel("Storyboard status")).toContainText(
        "Saved revision 5",
      );
      studio.reply = (r) =>
        plan(r, [outline[0], outline[2], outline[1], outline[3]]);
      await button("Create").click();
      await page.getByText("Planning options", { exact: true }).click();
      await button("Plan timed beats").click();
      await button("Use this plan").click();
      await expect(status).toContainText("Workflow ready");
      await page
        .getByRole("button", { name: /2\. Conversation continues/ })
        .click();
      await expect(prompt).toBeDisabled();
      expect(studio.generator.submissions).toHaveLength(0);
    }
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
      if (kind === "reorder") {
        if (!i) expect(prompt).toContain("Low lens.");
        expect(prompt.match(/Alice, [^.]*screen/g)).toHaveLength(1);
        expect(prompt).toMatch(
          i === 3 ? /Alice, [^.]*screen left/ : /Alice, [^.]*screen right/,
        );
        if (i === 2)
          expect(prompt).toMatch(/screen right[^.]*cross[^.]*screen left/);
      } else if (i === 1 && exchange) {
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
