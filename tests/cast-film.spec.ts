import { submitFirstCut } from "../qualification/first-cut.ts";
import { recording } from "./recording.ts";
import { readFile } from "node:fs/promises";
import { exportCut } from "../qualification/first-cut.ts";
import { h3Clip, wanClip } from "./footage.ts";
import { expect, type Page } from "@playwright/test";
import { beats, plan, test, type Studio } from "./planning-fixture.ts";

const scenario =
  "Wide: Alice on the left offers a key to Bob on the right. Close on Alice as Bob asks off screen “For me?” Close on Bob as he says “Thank you.” Wide again as Alice waves and Bob bows.";
const opening = {
  subject: "wide.png",
  role: "Opening image",
  details: "Alice left and Bob right",
};
const conversation: Studio["reply"] = (request) => {
  const [alice, bob] = request.cast ?? [];
  const outline = ["offers a key", "smiles", "nods", "waves goodbye"].map(
    (action, i) => {
      const wide = i === 0 || i === 3;
      return {
        ...beats[0],
        scene: "Hall",
        duration: 5,
        action,
        profile: wide ? "wan-opening@1" : "h3-ref2va@1",
        cast: wide
          ? [
              {
                memberId: alice?.id,
                textOnly: true,
                position: "Left",
                action: i ? "Waves" : "Offers key",
              },
              {
                memberId: bob?.id,
                textOnly: true,
                position: "Right",
                action: i ? "Bows" : "Waits",
              },
            ]
          : [
              {
                memberId: i === 1 ? alice?.id : bob?.id,
                principal: true,
                action,
              },
            ],
        pictures: wide
          ? [opening]
          : [
              {
                subject: i === 1 ? "Alice" : "Bob",
                role: "Character",
                details: i === 1 ? "Red coat" : "Green coat",
              },
            ],
      };
    },
  );
  const result = plan(request, outline);
  if (result.beats)
    return {
      ...result,
      facts: "Alice and Bob",
      deliveries: [1, 2].map((line) => ({
        line,
        shot: line + 1,
        speaker: "Bob",
        memberId: bob?.id,
        language: "English",
        offScreen: line === 1,
      })),
    };
  if (!result.shots) return result;
  return {
    shots: result.shots.map((shot, i) =>
      shot.profile === "wan-opening@1"
        ? {
            ...shot,
            subjects: "Alice and Bob",
            prompt: shot.action,
            inputs: { references: request.beats[i].references },
          }
        : {
            ...shot,
            subjects: shot.prompt.references[0].description,
            framing: "Close-up",
          },
    ),
  };
};
function buttons(page: Page) {
  return (name: string) => page.getByRole("button", { name, exact: true });
}
async function prepare(page: Page, studio: Studio, withVoice = true) {
  studio.reply = conversation;
  const button = buttons(page);
  await page.getByLabel("Project workflow").selectOption("");
  await button("Manage images").click();
  await page.getByLabel("Import reference").drop({
    files: ["alice", "alice-right", "bob", "wide"].map(
      (file) => `examples/cast/${file}.png`,
    ),
  });
  await button("wide.png").click();
  await page.getByLabel("Reference category").selectOption("Opening image");
  await page.getByLabel("Persistent details").fill(opening.details);
  await button("Close images").click();
  await button("Cast").click();
  for (const [name, image, voice] of [
    ["Alice", "alice.png", "1"],
    ["Bob", "bob.png", "2"],
  ]) {
    await button("Create film-only character").click();
    await page.getByRole("dialog").getByLabel("Name").fill(name);
    await page.getByLabel("Voice number").fill(voice);
    await button(image).click();
    if (name === "Alice") await button("alice-right.png").click();
    await page.getByLabel("Default portrait").selectOption({ label: image });
    if (withVoice && name === "Bob") {
      await page
        .getByLabel("Upload voice reference for Bob")
        .setInputFiles(recording("wav"));
      await expect(page.getByRole("dialog")).toContainText("sample.wav");
    }
    await button("Add member").click();
  }
  await button("Close Cast").click();
  await button("Plan from a brief").click();

  await page.getByLabel("Generation quality").selectOption("wide-large");
  await page.getByLabel("Film frame rate").fill("24");
  await page.getByLabel("Scenario").fill(scenario);
}
test("replanning dialogue uses the edited Cast cue for a recorded speaker", async ({
  page,
  studio,
}) => {
  const button = buttons(page);
  await prepare(page, studio);
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await button("Cast").click();
  await button("Edit Bob").click();
  await page.getByLabel("Voice number").fill("4");
  await button("Apply changes").click();
  await button("Close Cast").click();
  await button("Create").click();
  await button("Plan timed beats").click();
  await expect(page.getByLabel("Shot changes")).toContainText(
    "Bob (S4) off-screen",
  );
});

test("approve a Cast draft and replace one portrait after recovery", async ({
  page,
  studio,
}) => {
  test.setTimeout(300000);
  const button = buttons(page);
  await prepare(page, studio);
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  const changes = page.getByLabel("Shot changes");
  await expect(changes).toContainText("Offers key");
  await expect(changes).toContainText("Linked speaker · Bob");
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  studio.environment.FILMMAKER_PLANNER_BASE_URL = "http://127.0.0.1:1/v1";
  await studio.restart();
  await button("Storyboard").click();
  await page.getByRole("button", { name: /^2\./ }).click();
  await expect(page.getByLabel("Show Bob")).not.toBeChecked();
  await expect(
    page.getByLabel(/Off-screen speaker/).locator("option:checked"),
  ).toHaveText("Bob");
  const { generator } = studio;
  await supply(studio, "draft", 1);
  await button("Render").click();

  await page.getByLabel("Film frame rate").fill("24");
  await expect(page.getByLabel("Film summary", { exact: true })).toContainText(
    /Final 1024 × 576.*Draft 512 × 288.*No new stills/s,
  );
  expect(generator.submissions).toHaveLength(0);
  generator.faults.holdHistory = 2;
  try {
    await button("Render draft for approval").click();
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(2);
    await studio.restart();
  } finally {
    generator.release();
  }
  await button("Render").click();
  await button("Review cut").click({ timeout: 60000 });
  await checkFilm(page, "draft");
  expect(generator.submissions).toHaveLength(4);
  await checkInputs(studio, 1);
  const shot = page.getByLabel("Review shot");
  const take = page.getByLabel("Review take");
  const selections = async () => {
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    const ids = [];
    for (let index = 0; index < 4; index++) {
      await shot.selectOption({ index });
      await expect(take.locator("option:checked")).toContainText("in cut");
      ids.push(await take.inputValue());
    }
    return ids;
  };
  const before = await selections();
  await button("Storyboard").click();
  await page.getByRole("button", { name: /^2\./ }).click();
  await page
    .getByLabel("Alice portrait")
    .selectOption({ label: "alice-right.png" });
  await expect(
    page.getByText("Alice · Character · <Picture 1> · alice-right.png"),
  ).toBeVisible();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 2",
  );
  await button("Render").click();
  await button("Preview corrections").click();
  await expect(
    page
      .getByRole("region", { name: "Correction preview" })
      .getByRole("listitem"),
  ).toHaveText([
    /Shot 1.*Reuse/,
    /Shot 2.*Render/,
    /Shot 3.*Reuse/,
    /Shot 4.*Reuse/,
  ]);
  generator.outputOverrides.set(5, Buffer.from("invalid media"));
  generator.outputOverrides.set(
    6,
    await h3Clip(test.info().outputPath("new.mp4"), "512x288", "orange"),
  );
  await button("Apply corrections").click();
  await expect(button("Retry draft")).toBeEnabled({ timeout: 60000 });
  expect(generator.submissions).toHaveLength(5);
  await button("Review & export").click();
  expect(await selections()).toEqual(before);
  await button("Render").click();
  await button("Retry draft").click();
  await button("Review cut").click({ timeout: 60000 });
  const after = await selections();
  expect(after[1]).not.toBe(before[1]);
  expect(after).toEqual([before[0], after[1], before[2], before[3]]);
  await shot.selectOption({ index: 1 });
  await take.selectOption(before[1]);
  await expect(page.getByLabel("Take comparison player")).toHaveAttribute(
    "src",
    new RegExp(before[1]),
  );
  await take.selectOption(after[1]);
  expect(generator.submissions).toHaveLength(6);
  for (const graph of generator.submissions.slice(4)) {
    const [node] = graph["136"].inputs["ref_images.ref_image_0"] as string[];
    expect(generator.inputs.get(String(graph[node].inputs.image))).toEqual(
      await readFile("examples/cast/alice-right.png"),
    );
  }
  generator.faults.audioSlots = 0;
  await page.getByRole("tab", { name: "Export" }).click();
  await button("Render final").click();
  await expect(page.getByText(/Shot 2: .*Bob.*ComfyUI.*remove/i)).toBeVisible();
  expect(generator.submissions).toHaveLength(6);
  generator.faults.audioSlots = 3;
  await supply(studio, "final", 7);
  generator.faults.rejectSubmission = 8;
  generator.outputOverrides.set(11, generator.outputOverrides.get(8) as Buffer);
  await button("Render final").click();
  await expect(button("Retry final")).toBeEnabled({ timeout: 60000 });
  await button("Storyboard").click();
  await button("Cast").click();
  await button("Edit Bob").click();
  await button("Remove voice reference for Bob").click();
  await page
    .getByRole("dialog")
    .getByLabel("Name", { exact: true })
    .fill("Robert");
  await button("Apply changes").click();
  await button("Close Cast").click();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 3",
  );
  await button("Render").click();
  await button("Retry final").click();
  await button("Review cut").click({ timeout: 60000 });
  await button("Review & export").click();
  await checkFilm(page, "final");
  expect(generator.submissions).toHaveLength(11);
  const retried = Object.values(generator.submissions[10]).find(
    (n) => n.class_type === "LoadAudio",
  );
  expect(
    generator.inputs
      .get(String(retried?.inputs.audio))
      ?.equals(await readFile(test.info().outputPath("sample.wav"))),
  ).toBe(true);
  await checkInputs(studio, 7, "alice-right.png");
  await page.getByRole("tab", { name: "Compare & trim" }).click();
  await shot.selectOption({ index: 1 });
  await expect(page.getByLabel("Cut editor")).toContainText(
    "Bob · S2 · <Audio 1> · sample.wav",
  );
});

async function supply(studio: Studio, pass: "draft" | "final", start: number) {
  const size = pass === "draft" ? "512x288" : "1024x576";
  const file = (name: string) => test.info().outputPath(`${pass + name}.mp4`);
  const wide = await wanClip(file("wide"), size.replace("x", ":"));
  const alice = await h3Clip(file("alice"), size, "red");
  const bob = await h3Clip(file("bob"), size, "green");
  for (const [i, clip] of [wide, alice, bob, wide].entries())
    studio.generator.outputOverrides.set(start + i, clip);
}
async function checkFilm(page: Page, pass: "draft" | "final") {
  const player = page.getByLabel(
    pass === "draft" ? "Draft player" : "Film player",
  );
  await expect(player).toBeVisible({ timeout: 60000 });
  const id = Number((await player.getAttribute("src"))?.split("/")[3]);
  const width = pass === "draft" ? 512 : 1024;
  return exportCut(
    page,
    id,
    pass,
    test.info().outputPath(`${id}.mp4`),
    20,
    width,
    (width * 9) / 16,
    24,
  );
}
async function checkInputs(
  { generator }: Studio,
  start: number,
  portrait = "alice.png",
) {
  const sample = await readFile(test.info().outputPath("sample.wav"));
  const stages = [
    /Alice, Left, Offers key.*Bob, Right, Waits/,
    /Alice.*Close-up.*Bob \(S2\) off-screen.*<d>\[English\] For me\?<\/d>/s,
    /Bob.*Close-up.*<Subject 1> \(S2\) says <d>\[English\] Thank you\.<\/d>/s,
    /Alice, Left, Waves.*Bob, Right, Bows/,
  ];
  for (const [i, image] of [
    "wide.png",
    portrait,
    "bob.png",
    "wide.png",
  ].entries()) {
    const graph = generator.submissions[start + i - 1];
    const h3 = graph["136"]?.inputs;
    expect(Boolean(h3)).toBe(i === 1 || i === 2);
    if (h3) {
      const [audio] = h3["ref_audios.ref_audio_0"] as string[];
      expect(
        generator.inputs.get(String(graph[audio].inputs.audio))?.equals(sample),
      ).toBe(true);
    } else
      expect(
        Object.values(graph).some((node) => node.class_type === "LoadAudio"),
      ).toBe(false);
    const node = h3 ? (h3["ref_images.ref_image_0"] as string[])[0] : "15";
    expect(
      generator.inputs
        .get(String(graph[node].inputs.image))
        ?.equals(await readFile(`examples/cast/${image}`)),
    ).toBe(true);
    expect(h3?.prompt ?? graph["5"].inputs.text).toMatch(stages[i]);
  }
}

test("a saved H3 take without voice metadata still plays and can be reused", async ({
  page,
  studio,
}) => {
  await prepare(page, studio, false);
  await supply(studio, "final", 1);
  const button = buttons(page);
  await submitFirstCut(page, { direct: true });
  await button("Review cut").click({ timeout: 60000 });
  await studio.restart();
  await button("Review & export").click();
  await page.getByRole("tab", { name: "Compare & trim" }).click();
  await page.getByLabel("Review shot").selectOption({ index: 1 });
  await expect(page.getByLabel("Cut editor")).not.toContainText("<Audio");
  await checkFilm(page, "final");
  await button("Render").click();
  await button("Preview corrections").click();
  await expect(
    page
      .getByRole("region", { name: "Correction preview" })
      .getByRole("listitem"),
  ).toHaveText([
    /Shot 1.*Reuse/,
    /Shot 2.*Reuse/,
    /Shot 3.*Reuse/,
    /Shot 4.*Reuse/,
  ]);
  expect(studio.generator.submissions).toHaveLength(4);
});

test("direct Cast final retains a replacement on retry after removing the voice", async ({
  page,
  studio,
}) => {
  test.setTimeout(300000);
  await prepare(page, studio);
  await supply(studio, "final", 1);
  await submitFirstCut(page, { direct: true });
  await buttons(page)("Review cut").click({ timeout: 60000 });
  await checkFilm(page, "final");
  expect(studio.generator.submissions).toHaveLength(4);
  await checkInputs(studio, 1);
  const button = buttons(page);
  await button("Storyboard").click();
  await page.getByRole("button", { name: /^2\./ }).click();
  await button("Lock shot").click();
  await button("Cast").click();
  await button("Edit Bob").click();
  await button("Remove voice reference for Bob").click();
  await expect(page.getByRole("dialog")).toContainText("Unlock shot 2");
  await expect(button("Apply changes")).toBeDisabled();
  await button("Cancel").click();
  await button("Close Cast").click();
  await button("Unlock shot").click();
  await button("Cast").click();
  await button("Edit Bob").click();
  const replacement = recording("mp3", 2, 660);
  await page
    .getByLabel("Replace voice reference for Bob")
    .setInputFiles(replacement);
  await expect(page.getByRole("dialog")).toContainText("sample.mp3");
  await expect(page.getByRole("dialog")).toContainText(
    "Voice changes affect shots 2, 3",
  );
  await button("Apply changes").click();
  await button("Close Cast").click();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    /Saved revision/,
  );
  await button("Render").click();
  await button("Preview corrections").click();
  await expect(
    page
      .getByRole("region", { name: "Correction preview" })
      .getByRole("listitem"),
  ).toHaveText([
    /Shot 1.*Reuse/,
    /Shot 2.*Render.*Voice references/,
    /Shot 3.*Render.*Voice references/,
    /Shot 4.*Reuse/,
  ]);
  await button("Storyboard").click();
  await page.getByRole("button", { name: /^2\./ }).click();
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill(`Unrelated edit. ${await prompt.inputValue()}`);
  await page
    .getByLabel("Alice portrait")
    .selectOption({ label: "alice-right.png" });
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    /Saved revision/,
  );
  await button("Review & export").click();
  await page.getByRole("tab", { name: "Compare & trim" }).click();
  const review = page.getByLabel("Review shot");
  await review.selectOption({ index: 1 });
  const take = page.getByLabel("Review take");
  const old = await take.inputValue();
  await page.getByRole("tab", { name: "Retakes" }).click();
  await page.getByLabel("Retake shot 2").check();
  const generator = studio.generator;
  generator.outputOverrides.set(5, Buffer.from("invalid footage"));
  generator.outputOverrides.set(
    6,
    await h3Clip(
      test.info().outputPath("replacement.mp4"),
      "1024x576",
      "orange",
    ),
  );
  await button("Render 1 marked shot").click();
  await button("Render").click();
  await expect(button("Retry film")).toBeEnabled({ timeout: 60000 });
  await button("Storyboard").click();
  await button("Cast").click();
  await button("Edit Bob").click();
  await button("Remove voice reference for Bob").click();
  await button("Apply changes").click();
  await button("Close Cast").click();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    /Saved revision/,
  );
  await button("Render").click();
  await button("Retry film").click();
  await expect(page.getByLabel("Film job")).toContainText("Retakes ready", {
    timeout: 60000,
  });
  expect(generator.submissions).toHaveLength(6);
  for (const graph of generator.submissions.slice(4)) {
    const inputs = (submission: typeof graph) =>
      Object.values(submission).find(
        (n) => n.class_type === "MiniMaxH3ReferenceToVideo",
      )?.inputs;
    expect(inputs(graph)?.prompt).toEqual(
      inputs(generator.submissions[1])?.prompt,
    );
    const image = Object.values(graph).find(
      (n) => n.class_type === "LoadImage",
    );
    expect(generator.inputs.get(String(image?.inputs.image))).toEqual(
      await readFile("examples/cast/alice.png"),
    );
    const audio = Object.values(graph).find(
      (n) => n.class_type === "LoadAudio",
    );
    expect(
      generator.inputs
        .get(String(audio?.inputs.audio))
        ?.equals(replacement.buffer),
    ).toBe(true);
  }
  await studio.restart();
  await button("Review & export").click();
  await review.selectOption({ index: 1 });
  await take.selectOption({ index: 1 });
  const editor = page.getByLabel("Cut editor");
  await expect(editor).toContainText("Bob · S2 · <Audio 1> · sample.mp3");
  await take.selectOption(old);
  await expect(editor).toContainText("Bob · S2 · <Audio 1> · sample.wav");
  await checkFilm(page, "final");
});

for (const generate of [false, true])
  test(`planning uses selected Cast and Setting throughout a scene, image generation ${generate}`, async ({
    page,
    studio,
  }) => {
    const origin = new URL(page.url()).origin;
    const project = `${origin}/api/projects/${new URL(page.url()).searchParams.get("project")}`;
    const post = async (url: string, data: unknown) => {
      const result = await page.request.post(url, { data });
      await expect(result).toBeOK();
      return result.json();
    };
    const image = async (file: string) => ({
      defaultId: "item",
      items: [
        {
          id: "item",
          removed: false,
          description: file,
          upload: {
            filename: `${file}.jpg`,
            src:
              "data:image/jpeg;base64," +
              (await readFile(`examples/cyclist/${file}.jpg`)).toString(
                "base64",
              ),
          },
        },
      ],
    });
    const unwanted = await post(`${origin}/api/characters`, {
      name: "Unselected",
      images: await image("approach"),
    });
    await post(`${project}/cast`, unwanted);
    await post(`${origin}/api/settings`, { name: "Unrelated" });
    const character = await post(`${origin}/api/characters`, {
      name: "Cyclist",
      appearance: "Brown eyes",
      images: await image("rider"),
    });
    const member = await post(`${project}/cast`, character);
    const place = await post(`${origin}/api/settings`, {
      name: "Station",
      features: "Brass clock",
      images: await image("signal-box"),
    });
    const selected = await post(`${project}/settings`, place);
    const board = await (
      await page.request.get(`${project}/storyboard`)
    ).json();
    await post(`${project}/storyboard`, {
      ...board,
      cast: [member],
      filmSettings: [selected],
      allowImageGeneration: generate,
    });
    const contexts: string[] = [];
    studio.reply = (req) => {
      contexts.push(JSON.stringify(req));
      const outline = [
        ...beats,
        { ...beats[1], scene: "Road", action: "cycles away" },
      ].map((beat, i) => ({
        ...beat,
        duration: i ? 6 : 8,
        cast: [{ memberId: member.id }],
        settingId: i ? null : selected.id,
        pictures:
          req.beats?.[i]?.references?.length === 2
            ? beats[0].pictures
            : beat.pictures,
      }));
      const result = plan(req, outline);
      // The writer returns null for shots with no named scene.
      if (!generate && result.shots)
        return {
          shots: result.shots.map((shot) => ({
            ...shot,
            scene: shot.action === "cycles away" ? "Road" : null,
          })),
        };
      return result;
    };
    await page.reload();
    const button = buttons(page);
    await button("Create").click();
    await page
      .getByLabel("Scenario")
      .fill(
        "A cyclist enters the station, sits down, then cycles away on the road.",
      );
    await button("Plan timed beats").click();
    await expect(button("Use this plan")).toBeVisible();
    expect(contexts.join(" ")).toContain("Brass clock");
    expect(contexts.join(" ")).toContain("Brown eyes");
    expect(contexts.join(" ")).not.toMatch(/Unselected|Unrelated|approach/);
    expect(studio.generator.submissions).toHaveLength(0);
    await button("Use this plan").click();
    await expect(page.getByLabel("Shot Setting", { exact: true })).toHaveValue(
      selected.id,
    );
    await expect(page.getByLabel("Show Cyclist")).toBeChecked();
    await page.getByRole("button", { name: /^2\./ }).click();
    await expect(page.getByLabel("Shot Setting", { exact: true })).toHaveValue(
      selected.id,
    );
    await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
      /Station.*<Picture 2>/,
    );
    await page.getByRole("button", { name: /^3\./ }).click();
    await expect(page.getByLabel("Shot Setting", { exact: true })).toHaveValue(
      "",
    );
  });
