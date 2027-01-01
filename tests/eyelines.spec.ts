import { readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import { plan, test, beats } from "./planning-fixture.ts";
import { footage } from "./footage.ts";
import { generateFilm } from "./studio.ts";
import { recording } from "./recording.ts";

for (const left of ["Alice", "Bob"])
  test(`H3 conversation with ${left} on the left keeps eyelines through singles and an insert`, async ({
    page,
    studio,
  }) => {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const api = new URL(
      `/api/projects/${new URL(page.url()).searchParams.get("project")}`,
      page.url(),
    ).href;
    const board = await (await page.request.get(`${api}/storyboard`)).json();
    const cast = await Promise.all(
      ["Alice", "Bob"].map(async (name, i) => {
        const file = `${name.toLowerCase()}.png`;
        const portrait = await readFile(`examples/cast/${file}`);
        const audio = recording("wav", 1, 330 + i * 110).buffer;
        const image = await page.request.post(`${api}/images?name=${file}`, {
          data: portrait,
        });
        const voice = await page.request.post(
          `${api}/voices?name=${name}.wav`,
          { data: audio },
        );
        await expect(image).toBeOK();
        await expect(voice).toBeOK();
        const { id } = await image.json();
        return {
          file,
          portrait,
          audio,
          member: {
            id: `p${i}`,
            name,
            voice: i + 1,
            voiceReference: await voice.json(),
            appearance: "",
            costume: "",
            defaultPortraitId: id,
            portraitIds: [id],
          },
        };
      }),
    );
    const clock = await readFile("examples/cyclist/approach.jpg");
    await expect(
      await page.request.post(`${api}/images?name=clock.jpg`, { data: clock }),
    ).toBeOK();
    await expect(
      await page.request.post(`${api}/storyboard`, {
        data: { ...board, cast: cast.map((c) => c.member) },
      }),
    ).toBeOK();
    await page.reload();
    await button("Storyboard").click();
    const [alice, bob] = cast;
    const views = [
      { action: "Wide conversation", visible: cast },
      { action: "Medium both look at each other", visible: cast },
      { action: "Close-up Alice listens", visible: [alice] },
      { action: "Close-up Bob listens", visible: [bob] },
      { action: "Insert of a clock", visible: [] },
      { action: "Close-up Alice glances away", visible: [alice] },
      { action: "Wide return", visible: cast },
    ];
    const outline = views.map(({ action, visible }, i) => ({
      ...beats[0],
      action,
      duration: 5,
      faceToFace: i !== 4,
      pictures:
        i === 4
          ? [{ role: "Setting", subject: "clock.jpg", details: "Clock" }]
          : visible.map(({ file, member }) => ({
              role: "Character",
              subject: file,
              details: member.name,
            })),
      cast: visible.map(({ member }) => ({
        memberId: member.id,
        position:
          !i && member.name === left
            ? "left"
            : visible.length === 1
              ? "centred"
              : "",
        action: i === 5 ? "glances away" : "",
      })),
    }));
    studio.reply = (r) => {
      const reply = plan(r, outline);
      if (reply.beats)
        return {
          ...reply,
          deliveries: [bob, alice].map(({ member }, i) => ({
            line: i + 1,
            shot: i + 3,
            speaker: member.name,
            memberId: member.id,
            language: "English",
            offScreen: true,
          })),
        };
      for (const shot of reply.shots ?? []) {
        shot.framing = shot.action.split(" ")[0];
      }
      return reply;
    };
    await button("Plan from a brief").click();
    await page
      .getByLabel("Scenario")
      .fill(
        `Conversation with ${left} on the left. Wide, then medium. On Alice, Bob asks off-screen “Ready?” On Bob, Alice answers off-screen “Yes.” Insert of a clock. Alice glances away. Back to wide.`,
      );
    await page.getByText("Planning options", { exact: true }).click();
    await page.getByLabel("Target runtime").fill("35");
    await button("Plan timed beats").click();
    await button("Use this plan").click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      "Saved revision 2",
    );
    await page.reload();
    await page
      .getByRole("button", { name: /2\. Medium both look at each other/ })
      .click();
    await button("Reverse input order").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      "Saved revision 3",
    );
    studio.environment.FILMMAKER_PLANNER_BASE_URL = "http://127.0.0.1:1/v1";
    await studio.restart();
    const clip = footage("green", 5, true);
    const { generator } = studio;
    for (const i of views.keys()) generator.outputOverrides.set(i + 1, clip);
    generator.release();
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(views.length);
    for (const [i, graph] of generator.submissions.entries()) {
      const inputs = graph["136"].inputs;
      const prompt = String(inputs.prompt);
      const people = i === 1 ? [bob, alice] : views[i].visible;
      expect(
        Object.values(graph).filter((n) => n.class_type === "LoadImage"),
      ).toHaveLength(i === 4 ? 1 : people.length);
      if (i === 4) {
        const [node] = inputs["ref_images.ref_image_0"] as string[];
        expect(
          generator.inputs.get(String(graph[node].inputs.image))?.equals(clock),
        ).toBe(true);
      }
      for (const [j, { portrait, member }] of people.entries()) {
        const [node] = inputs[`ref_images.ref_image_${j}`] as string[];
        expect(
          generator.inputs
            .get(String(graph[node].inputs.image))
            ?.equals(portrait),
        ).toBe(true);
        const subject = `${member.name}, <Subject ${j + 1}> in <Picture ${j + 1}>`;
        if (i !== 5)
          expect(prompt).toMatch(
            new RegExp(
              subject +
                "[^.]*looks " +
                (member.name === left ? "right" : "left"),
              "i",
            ),
          );
        if (people.length === 2)
          expect(prompt).toMatch(
            new RegExp(
              subject +
                "[^.]*screen " +
                (member.name === left ? "left" : "right"),
              "i",
            ),
          );
        else expect(prompt).toContain("centred");
      }
      if (people.length < 2) expect(prompt).not.toMatch(/screen (left|right)/i);
      if (i === 4 || i === 5) expect(prompt).not.toMatch(/looks (left|right)/i);
      if (i === 5) expect(prompt).toContain("glances away");
      if (i === 2 || i === 3) {
        const { audio, member } = i === 2 ? bob : alice;
        const [node] = inputs["ref_audios.ref_audio_0"] as string[];
        expect(
          generator.inputs.get(String(graph[node].inputs.audio))?.equals(audio),
        ).toBe(true);
        expect(prompt).toContain(
          `off-screen ${member.name} (S${member.voice})`,
        );
        expect(prompt).not.toContain(`${member.name}, <Subject`);
      }
    }
  });
