import { readFile, rename } from "node:fs/promises";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { recording } from "./recording.ts";
import { blankShot, type Performance } from "../shared/storyboard.ts";
import { startGenerator } from "./generator.ts";
import {
  startStudio,
  generateFilm,
  openStandaloneTestRender,
} from "./studio.ts";
import { footage } from "./footage.ts";

async function setup(
  page: Page,
  info: TestInfo,
  names = ["Alice", "Bob"],
  portraitCount = names.length,
) {
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const stop = async () => {
    await studio.stop();
    await generator.stop();
  };
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Conversation");
    await button("Create project").click();
    await button("Storyboard").click();
    const endpoint =
      studio.url +
      "/api/projects/" +
      new URL(page.url()).searchParams.get("project");
    const images = await Promise.all(
      ["rider.jpg", "approach.jpg", "signal-box.jpg"].map(async (name) => {
        const data = await readFile(`examples/cyclist/${name}`);
        const image = await page.request.post(
          `${endpoint}/images?name=${name}`,
          { data },
        );
        await expect(image).toBeOK();
        return { ...(await image.json()), data };
      }),
    );
    const cast = names.map((name, i) => ({
      id: name,
      name,
      appearance: i ? "Grey hair" : "Brown eyes",
      costume: "Coat",
      portraitIds: i < portraitCount ? [images[i].id] : [],
      defaultPortraitId: i < portraitCount ? images[i].id : undefined,
    }));
    const board = await (
      await page.request.get(`${endpoint}/storyboard`)
    ).json();
    async function open(shots: object[], performances?: Performance[]) {
      await expect(
        await page.request.post(`${endpoint}/storyboard`, {
          data: {
            ...board,
            brief: {
              ...board.brief,
              scenario:
                performances?.map((p) => JSON.stringify(p.text)).join("\n") ??
                board.brief.scenario,
              performances,
            },
            cast,
            shots,
          },
        }),
      ).toBeOK();
      await page.reload();
      await button("Storyboard").click();
    }
    async function voiceScene(linked = true, secondCue = false) {
      const file = recording("mp3");
      const response = await page.request.post(
        `${endpoint}/voices?name=sample.mp3`,
        { data: file.buffer },
      );
      await expect(response).toBeOK();
      const asset = await response.json();
      Object.assign(cast[0], {
        portraitIds: [],
        defaultPortraitId: undefined,
        voiceReference: asset,
      });
      const shot = {
        ...blankShot(),
        profile: "h3-ref2va@1",
        duration: 5,
        dialogue: "Wait!",
        prompt:
          "Hold on the station.\n[Shot 1] Alice (S2) off-screen speaks from 1 to 2 seconds: <d>[English] Wait!</d>",
        inputs: { references: [{ role: "Setting", imageId: images[2].id }] },
      };
      const line = {
        shotId: shot.id,
        speaker: "Alice",
        voice: 2,
        memberId: linked ? "Alice" : undefined,
        language: "English",
        text: "Wait!",
        start: 1,
        end: 2,
        offScreen: true,
      };
      const lines = [line];
      if (secondCue) {
        shot.prompt +=
          " Alice (S3) off-screen speaks from 3 to 4 seconds: <d>[English] Stop!</d>";
        shot.dialogue += "\nStop!";
        lines.push({ ...line, text: "Stop!", voice: 3, start: 3, end: 4 });
      }
      await open([shot], lines);
      return { file, asset, shot };
    }
    return {
      generator,
      images,
      button,
      open,
      endpoint,
      stop,
      voiceScene,
      cast,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

test("renaming a member keeps a locked shot's submitted name until unlocked", async ({
  page,
}, info) => {
  const { generator, open, button, stop } = await setup(page, info);
  try {
    const clip = footage("blue", 5, true);
    for (const i of [1, 2]) generator.outputOverrides.set(i, clip);
    await open(
      [true, false].map((locked) => ({
        ...blankShot(),
        locked,
        duration: 5,
        profile: "h3-ref2va@1",
        prompt: "Waves.",
        cast: [{ memberId: "Alice" }],
      })),
    );
    await button("Cast").click();
    await button("Edit Alice").click();
    await page.getByRole("dialog").getByLabel("Name").fill("Ally");
    await button("Apply changes").click();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await page.reload();
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(2);
    expect(generator.submissions.map((g) => g["136"].inputs.prompt)).toEqual([
      expect.stringContaining("Alice,"),
      expect.stringContaining("Ally,"),
    ]);
  } finally {
    await stop();
  }
});

test("H3 close-ups submit the correct Cast portrait and keep the mapping on each take", async ({
  page,
}, info) => {
  const { generator, images, open, endpoint, button, stop } = await setup(
    page,
    info,
  );
  try {
    const clip = footage("blue", 5, true);
    for (const i of [1, 2]) generator.outputOverrides.set(i, clip);
    const shots = ["Alice", "Bob"].map((memberId) => ({
      ...blankShot(),
      duration: 5,
      profile: "h3-ref2va@1",
      prompt: "Slow push in.",
      cast: [{ memberId, position: "Left", action: "Waves" }],
    }));
    await open(shots);
    await expect(
      page.getByText("Alice · Character · <Picture 1> · rider.jpg"),
    ).toBeVisible();
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(2);
    const takes = await (await page.request.get(`${endpoint}/takes`)).json();
    for (const [i, graph] of generator.submissions.entries()) {
      const [node] = graph["136"].inputs["ref_images.ref_image_0"] as string[];
      expect(
        generator.inputs
          .get(String(graph[node].inputs.image))
          ?.equals(images[i].data),
      ).toBe(true);
      const memberId = shots[i].cast[0].memberId;
      const prompt = String(graph["136"].inputs.prompt);
      for (const word of [
        memberId,
        "<Picture 1>",
        "Left",
        "Waves",
        "Slow push in.",
      ])
        expect(prompt).toContain(word);
      expect(takes).toContainEqual(
        expect.objectContaining({
          shotId: shots[i].id,
          cast: [
            expect.objectContaining({ memberId, portraitId: images[i].id }),
          ],
          references: [
            expect.objectContaining({
              image: expect.objectContaining({ sha256: images[i].sha256 }),
            }),
          ],
        }),
      );
    }
    await button("Review & export").click();
    await expect(page.getByLabel("Film player")).toBeVisible({
      timeout: 60000,
    });
    await openStandaloneTestRender(page);
    await button("Take 1 · ready").click();
    await expect(page.getByLabel("Take monitor")).toContainText(
      "Alice · Character · rider.jpg",
    );
  } finally {
    await stop();
  }
});
test("a third visible person needs text guidance before H3 can render", async ({
  page,
}, info) => {
  const names = ["Alice", "Bob", "Carla"];
  const { generator, open, button, stop } = await setup(page, info, names);
  try {
    await open([
      {
        ...blankShot(),
        duration: 5,
        profile: "h3-ref2va@1",
        prompt: "Three friends meet.",
        cast: names.map((memberId) => ({ memberId })),
      },
    ]);
    await expect(
      page.getByText(/H3 accepts up to two portraits/).first(),
    ).toBeVisible();
    await page.getByLabel("Carla text only").check();
    await expect(
      page.getByText("Carla · Text only", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Bob · Character · <Picture 2> · approach.jpg"),
    ).toBeVisible();
    await button("Reverse input order").click();
    await expect(
      page.getByText("Bob · Character · <Picture 1> · approach.jpg"),
    ).toBeVisible();
    expect(generator.submissions).toHaveLength(0);
  } finally {
    await stop();
  }
});

test("Shared H3 reverses both portraits and the prop without changing the handover", async ({
  page,
}, info) => {
  const { generator, images, open, button, stop } = await setup(page, info);
  try {
    generator.outputOverrides.set(1, footage("red", 5, true));
    await open([
      {
        ...blankShot(),
        duration: 5,
        profile: "h3-ref2va@1",
        prompt:
          "<Subject 1> is the box in <Picture 1>. Pan as Bob says (S1) <d>[English] Here.</d>",
        inputs: { references: [{ role: "Setting", imageId: images[2].id }] },
        cast: [
          { memberId: "Alice", position: "Left", action: "Takes box" },
          { memberId: "Bob", principal: true, action: "Gives box" },
        ],
      },
    ]);
    await expect(
      page.getByText("Alice · Character · <Picture 2> · rider.jpg"),
    ).toBeVisible();
    await expect(
      page.getByText("Bob · Character · <Picture 3> · approach.jpg"),
    ).toBeVisible();
    await page.getByLabel("Alice text only").check();
    await expect(
      page.getByText("Alice · Text only", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Bob · Character · <Picture 2> · approach.jpg"),
    ).toBeVisible();
    await page.getByLabel("Alice text only").uncheck();
    await button("Reverse input order").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await page.reload();
    await button("Storyboard").click();
    await expect(
      page.getByText("Bob · Character · <Picture 1> · approach.jpg"),
    ).toBeVisible();
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    const graph = generator.submissions[0];
    for (const [i, image] of [images[1], images[0], images[2]].entries()) {
      const [node] = graph["136"].inputs[
        `ref_images.ref_image_${i}`
      ] as string[];
      expect(
        generator.inputs
          .get(String(graph[node].inputs.image))
          ?.equals(image.data),
      ).toBe(true);
    }
    const prompt = String(graph["136"].inputs.prompt);
    for (const word of [
      "<Subject 3> is the box in <Picture 3>",
      "Bob, <Subject 1> in <Picture 1>",
      "Alice, <Subject 2> in <Picture 2>",
      "Bob",
      "<Picture 1>",
      "Alice",
      "Takes box",
      "Gives box",
      "Pan as Bob says (S1) <d>[English] Here.</d>",
    ])
      expect(prompt).toContain(word);
  } finally {
    await stop();
  }
});

test("Wan requires explicit portrait omission and tracks a shared opening through its continuation", async ({
  page,
}, info) => {
  const { generator, images, open, button, endpoint, stop } = await setup(
    page,
    info,
  );
  try {
    const clip = footage("red", 5, false);
    for (const i of [1, 2, 3]) generator.outputOverrides.set(i, clip);
    const shot = {
      ...blankShot(),
      profile: "h3-ref2va@1",
      duration: 5,
      prompt: "Wide pan.",
      cast: [{ memberId: "Alice", principal: true }, { memberId: "Bob" }],
    };
    await open([
      shot,
      {
        ...blankShot(),
        profile: "wan-opening@1",
        duration: 5,
        prompt: "Follow them.",
        cast: [{ memberId: "Bob", textOnly: true }],
        continuation: { shotId: shot.id, frame: "cut-end" },
      },
      { ...blankShot(), profile: "wan-text@1", prompt: "Clouds." },
    ]);
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Planned workflow").selectOption("wan-opening@1");
    await expect(page.getByText(/Wan cannot use Alice/)).toBeVisible();
    await expect(
      page.getByText(
        /cannot combine portraits.*opening image.*H3.*two portraits.*text only/i,
      ),
    ).toBeVisible();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await button("Render").click();
    await expect(
      page.getByLabel("Workflow check", { exact: true }),
    ).toContainText("Shot 1: Wan cannot use Alice");
    await expect(button("Render final now")).toBeDisabled();
    expect(generator.submissions).toHaveLength(0);
    await button("Storyboard").click();
    await page.getByLabel("Alice text only").check();
    await page.getByLabel("Bob text only").check();
    await button("Choose opening image for shot 1").click();
    await button("signal-box.jpg").click();
    await button("Use as opening image").click();
    await expect(
      page.getByText("Alice · Opening image · signal-box.jpg"),
    ).toBeVisible();
    await expect(
      page.getByText("Bob · Opening image · signal-box.jpg"),
    ).toBeVisible();
    expect(generator.submissions).toHaveLength(0);
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 3",
    );
    await generateFilm(page);
    await button("Review & export").click();
    await expect(page.getByLabel("Film player")).toBeVisible({
      timeout: 60000,
    });
    const [first, second, last] = generator.submissions;
    expect(
      generator.inputs
        .get(String(first["15"].inputs.image))
        ?.equals(images[2].data),
    ).toBe(true);
    expect(
      generator.inputs
        .get(String(second["15"].inputs.image))
        ?.equals(images[2].data),
    ).toBe(false);
    expect(first["5"].inputs.text).toMatch(/Wide pan.*Alice.*Bob/s);
    expect(second["5"].inputs.text).toMatch(/Follow them.*Bob/s);
    expect(last["5"].inputs.text).toBe("Clouds.");
    const current = async () =>
      (await (await page.request.get(`${endpoint}/films`)).json()).current
        .takeIds;
    const previous = await current();
    await button("Storyboard").click();
    await page.getByLabel("Alice action").fill("Nods");
    await button("Save storyboard").click();
    await button("Render").click();
    await button("Preview corrections").click();
    await expect(
      page
        .getByRole("region", { name: "Correction preview" })
        .getByRole("listitem"),
    ).toHaveText([
      /Shot 1.*Render.*Cast/,
      /Shot 2.*Render.*Follows shot 1/,
      /Shot 3.*Reuse/,
    ]);
    expect(await current()).toEqual(previous);
    expect(generator.submissions).toHaveLength(3);
  } finally {
    await stop();
  }
});

test("A missing Cast portrait blocks the entire film before any submission", async ({
  page,
}, info) => {
  const { generator, images, open, button, stop } = await setup(page, info);
  try {
    await open([
      { ...blankShot(), profile: "wan-text@1", prompt: "Clouds." },
      {
        ...blankShot(),
        duration: 5,
        profile: "h3-ref2va@1",
        prompt: "Close up.",
        cast: [{ memberId: "Alice" }],
      },
    ]);
    const project = new URL(page.url()).searchParams.get("project");
    if (!project) throw Error("Missing project");
    const file = info.outputPath(
      "library",
      project,
      "images",
      `${images[0].id}.jpg`,
    );
    await rename(file, `${file}.missing`);
    await button("Check storyboard").click();
    await expect(
      page.getByLabel("Workflow check", { exact: true }),
    ).toContainText("Missing or changed reference file: rider.jpg");
    await button("Render").click();
    await expect(button("Render final now")).toBeDisabled();
    expect(generator.submissions).toHaveLength(0);
  } finally {
    await stop();
  }
});

test("H3 stages a voice reference once for repeated lines and saves the visible speaker's take", async ({
  page,
}, info) => {
  const { generator, open, endpoint, button, stop } = await setup(page, info);
  try {
    generator.outputOverrides.set(1, footage("blue", 5, true));
    const script =
      "Pan left. Host (S2) speaks from 1 to 2 seconds: <d>[French] Salut.</d> Host (S2) speaks from 3 to 4 seconds: <d>[French] Viens.</d>";
    const shot = {
      ...blankShot(),
      profile: "h3-ref2va@1",
      duration: 5,
      dialogue: "Salut.\nViens.",
      prompt:
        "subject_definitions:\n<Subject 1> is the host in <Picture 1>.\n\nsummary: [reference generation] Greetings.\n\nretention_analysis:\n<Subject 1>: fully_preserved - face.\n\ndetailed_description:\n[Shot 1] " +
        script +
        "\n\noverall_soundscape: Waves.\n\nnon_diegetic_music: None.",
      cast: [{ memberId: "Alice" }],
    };
    await open(
      [shot],
      ["Salut.", "Viens."].map((text, i) => ({
        text,
        memberId: "Alice",
        speaker: "Host",
        voice: 2,
        offScreen: false,
        shotId: shot.id,
        start: 1 + i * 2,
        end: 2 + i * 2,
        language: "French",
      })),
    );
    await button("Cast").click();
    await button("Edit Alice").click();
    const file = recording("wav");
    await page
      .getByLabel("Upload voice reference for Alice")
      .setInputFiles(file);
    await expect(page.getByRole("dialog")).toContainText("sample.wav");
    await button("Apply changes").click();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await expect(
      page.getByText("Alice · S2 · <Audio 1> · sample.wav"),
    ).toBeVisible();
    await button("Render").click();
    await expect(button("Render final now")).toBeEnabled();
    await button("Render final now").click();
    await button("Review & export").click();
    await expect(page.getByLabel("Film player")).toBeVisible({
      timeout: 60000,
    });
    const player = page.getByLabel("Film player");
    await player.evaluate(async (video: HTMLVideoElement) => {
      await video.play();
    });
    await expect
      .poll(() =>
        player.evaluate((video: HTMLVideoElement) => video.currentTime),
      )
      .toBeGreaterThan(0);
    const graph = generator.submissions[0];
    const h3 = Object.values(graph).find(
      (n) => n.class_type === "MiniMaxH3ReferenceToVideo",
    )?.inputs;
    if (!h3) throw Error("H3 conditioning missing");
    expect(
      Object.values(graph).filter((n) => n.class_type === "LoadAudio"),
    ).toHaveLength(1);
    const [loader] = h3["ref_audios.ref_audio_0"] as string[];
    expect(
      generator.inputs
        .get(String(graph[loader].inputs.audio))
        ?.equals(file.buffer),
    ).toBe(true);
    const [vae] = h3.audio_vae as string[];
    expect(graph[vae].inputs.vae_name).toContain("audio_vae");
    for (const text of [
      "<Audio 1> is the voice-timbre reference for <Subject 1> (S2)",
      "[reference generation + audio reference]",
      "<Audio 1>: reference -",
      "Pan left. <Subject 1> (S2) says <d>[French] Salut.</d> <Subject 1> (S2) says <d>[French] Viens.</d>",
      "Waves.",
      "non_diegetic_music: None.",
    ])
      expect(h3.prompt).toContain(text);
    const [take] = await (await page.request.get(`${endpoint}/takes`)).json();
    expect(take.voices).toMatchObject([
      {
        memberId: "Alice",
        voice: 2,
        asset: {
          name: "sample.wav",
          sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
        },
      },
    ]);
    expect(take.prompt).toBe(h3.prompt);
    await openStandaloneTestRender(page);
    await button("Take 1 · ready").click();
    await expect(page.getByLabel("Take monitor")).toContainText(
      `Alice · S2 · <Audio 1> · sample.wav · ${take.voices[0].asset.sha256.slice(0, 12)}`,
    );
  } finally {
    await stop();
  }
});

test("an off-screen voice reference needs a linked line and no portrait", async ({
  page,
}, info) => {
  const { generator, button, voiceScene, stop } = await setup(page, info);
  try {
    generator.outputOverrides.set(1, footage("blue", 5, true));
    const { file } = await voiceScene(false);
    await expect(page.getByText("Unlinked · S2 · Wait!")).toBeVisible();
    await expect(page.getByText(/<Audio 1>/)).toHaveCount(0);
    await page.getByLabel(/Off-screen speaker · Wait!/).selectOption("Alice");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await generateFilm(page);
    await button("Review & export").click();
    await expect(page.getByLabel("Film player")).toBeVisible({
      timeout: 60000,
    });
    const graph = generator.submissions[0];
    const h3 = Object.values(graph).find(
      (n) => n.class_type === "MiniMaxH3ReferenceToVideo",
    )?.inputs;
    if (!h3) throw Error("H3 conditioning missing");
    const [loader] = h3["ref_audios.ref_audio_0"] as string[];
    expect(
      generator.inputs
        .get(String(graph[loader].inputs.audio))
        ?.equals(file.buffer),
    ).toBe(true);
    expect(
      Object.values(graph).filter((n) => n.class_type === "LoadImage"),
    ).toHaveLength(1);
    expect(h3.prompt).toContain(
      "Alice (S2) off-screen says <d>[English] Wait!</d>",
    );
    expect(h3.prompt).not.toContain("speaks from");
    expect(h3.prompt).toContain(
      "<Audio 1> is the voice-timbre reference for off-screen Alice (S2)",
    );
    expect(h3.prompt).not.toContain("<Subject");
  } finally {
    await stop();
  }
});

test("voice reference preflight identifies missing recordings and incompatible ComfyUI inputs", async ({
  page,
}, info) => {
  const { generator, button, voiceScene, stop } = await setup(page, info);
  try {
    const { asset } = await voiceScene();
    const project = new URL(page.url()).searchParams.get("project");
    if (!project) throw Error("No project");
    const path = info.outputPath(
      "library",
      project,
      "voices",
      `${asset.id}.mp3`,
    );
    await rename(path, `${path}.missing`);
    const check = page.getByLabel("Workflow check", { exact: true });
    await button("Check storyboard").click();
    await expect(check).toContainText(/Shot 1: .*Alice.*sample\.mp3.*replace/i);
    await rename(`${path}.missing`, path);
    generator.faults.audioSlots = 0;
    await button("Check storyboard").click();
    await expect(check).toContainText(/Shot 1: .*Alice.*ComfyUI.*remove/i);
    await button("Render").click();
    await expect(button("Render final now")).toBeDisabled();
    expect(generator.submissions).toHaveLength(0);
  } finally {
    await stop();
  }
});

test("voice reference requires a consistent cue for a linked speaker", async ({
  page,
}, info) => {
  const { generator, button, voiceScene, stop } = await setup(page, info);
  try {
    await voiceScene(true, true);
    await button("Check storyboard").click();
    await expect(
      page.getByLabel("Workflow check", { exact: true }),
    ).toContainText(/Shot 1: .*Alice.*S2.*S3.*relink/i);
    expect(generator.submissions).toHaveLength(0);
  } finally {
    await stop();
  }
});

test("Unlinked speech keeps the legacy H3 graph without audio conditioning support", async ({
  page,
}, info) => {
  const { generator, button, voiceScene, stop } = await setup(page, info);
  try {
    generator.faults.audioSlots = 0;
    generator.faults.missingNode = "LoadAudio";
    generator.outputOverrides.set(1, footage("blue", 5, true));
    const { shot } = await voiceScene(false);
    await generateFilm(page);
    await button("Review & export").click();
    await expect(page.getByLabel("Film player")).toBeVisible({
      timeout: 60000,
    });
    const nodes = Object.values(generator.submissions[0]);
    expect(nodes.some((n) => n.class_type === "LoadAudio")).toBe(false);
    const h3 = nodes.find(
      (n) => n.class_type === "MiniMaxH3ReferenceToVideo",
    )?.inputs;
    expect(h3?.prompt).toBe(
      shot.prompt.replace("speaks from 1 to 2 seconds:", "says"),
    );
    expect(Object.keys(h3 ?? {}).some((k) => k.startsWith("ref_audios"))).toBe(
      false,
    );
    expect(generator.uploads).toHaveLength(1);
  } finally {
    await stop();
  }
});

async function conversation(
  page: Page,
  scene: Awaited<ReturnType<typeof setup>>,
  variant: "fourth" | "conflict" | "normal" = "normal",
) {
  const files = [];
  const assets = [];
  for (const [i, member] of scene.cast
    .slice(0, variant === "fourth" ? 4 : 3)
    .entries()) {
    const file = recording("wav", 1, 330 + i * 110);
    files.push(file.buffer);
    const res = await page.request.post(
      `${scene.endpoint}/voices?name=${member.name}.wav`,
      { data: file.buffer },
    );
    await expect(res).toBeOK();
    const voiceReference = await res.json();
    assets.push(voiceReference);
    Object.assign(member, { voiceReference });
  }
  const mixed = {
    ...blankShot(),
    profile: "h3-ref2va@1",
    duration: 5,
    cast: [{ memberId: "Alice" }, { memberId: "Bob" }],
    dialogue: "Go!\nWait!",
    prompt:
      "Pan.\n[Shot 1] Dee (S1) off-screen speaks from 1 to 2 seconds: <d>[English] Go!</d> Bob (S2) speaks from 2 to 3 seconds: <d>[English] Wait!</d>",
  };
  const full = {
    ...mixed,
    id: blankShot().id,
    dialogue: "Where?\nHere.\nSure?\nYes.",
    prompt:
      "Hold.\n[Shot 1] Alice (S3) speaks from 0 to 1 seconds: <d>[English] Where?</d> Bob (S2) speaks from 1 to 2 seconds: <d>[English] Here.</d> Alice (S3) speaks from 2 to 3 seconds: <d>[English] Sure?</d> Carla (S4) off-screen speaks from 3 to 4 seconds: <d>[English] Yes.</d>",
  };
  function line(
    shotId: string,
    speaker: string,
    voice: number,
    text: string,
    start: number,
    offScreen = false,
  ) {
    return {
      shotId,
      speaker,
      memberId: speaker,
      voice,
      text,
      start,
      end: start + 1,
      offScreen,
      language: "English",
    };
  }
  const lines = [
    line(mixed.id, "Dee", 1, "Go!", 1, true),
    line(mixed.id, "Bob", 2, "Wait!", 2),
    line(full.id, "Alice", 3, "Where?", 0),
    line(full.id, "Bob", 2, "Here.", 1),
    line(full.id, "Alice", 3, "Sure?", 2),
    line(full.id, "Carla", 4, "Yes.", 3, true),
  ];
  if (variant === "conflict") {
    lines[5].voice = 2;
    full.prompt = full.prompt.replace("Carla (S4)", "Carla (S2)");
  }
  if (variant === "fourth") {
    lines[4] = line(full.id, "Dee", 1, "Sure?", 2, true);
    full.prompt = full.prompt.replace(
      "Alice (S3) speaks from 2",
      "Dee (S1) off-screen speaks from 2",
    );
  }
  // Cast order must not determine audio slots.
  scene.cast.reverse();
  await scene.open([mixed, full], lines);
  return { files, mixed, full, assets };
}

test("H3 conversation keeps dialogue order across mixed recordings and reversed portraits", async ({
  page,
}, info) => {
  const scene = await setup(page, info, ["Alice", "Bob", "Carla", "Dee"], 2);
  const { button, generator } = scene;
  try {
    const { files } = await conversation(page, scene);
    await expect(page.getByText("Dee · S1 · No voice reference")).toBeVisible();
    await expect(
      page.getByText("Bob · S2 · <Audio 1> · Bob.wav"),
    ).toBeVisible();
    await page.getByLabel("Speaker · Wait!").selectOption("Alice");
    await expect(
      page.getByText("Alice · S2 · <Audio 1> · Alice.wav"),
    ).toBeVisible();
    await page.getByLabel("Speaker · Wait!").selectOption("Bob");
    await page.getByRole("button", { name: /^2\. Hold/ }).click();
    await button("Reverse input order").click();
    await expect(
      page.getByText("Alice · S3 · <Audio 1> · Alice.wav"),
    ).toBeVisible();
    await expect(
      page.getByText("Bob · S2 · <Audio 2> · Bob.wav"),
    ).toBeVisible();
    await expect(
      page.getByText("Carla · S4 · <Audio 3> · Carla.wav"),
    ).toBeVisible();
    const clip = footage("blue", 5, true);
    for (const i of [1, 2]) generator.outputOverrides.set(i, clip);
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(2);
    for (const [i, graph] of generator.submissions.entries()) {
      const nodes = Object.values(graph);
      const h3 = nodes.find(
        (n) => n.class_type === "MiniMaxH3ReferenceToVideo",
      )?.inputs;
      if (!h3) throw Error("Missing H3");
      const audio = i ? files : [files[1]];
      for (const [slot, portrait] of (i ? [1, 0] : [0, 1]).entries()) {
        const [loader] = h3[`ref_images.ref_image_${slot}`] as string[];
        expect(
          generator.inputs
            .get(String(graph[loader].inputs.image))
            ?.equals(scene.images[portrait].data),
        ).toBe(true);
      }
      expect(nodes.filter((n) => n.class_type === "LoadAudio")).toHaveLength(
        audio.length,
      );
      expect(nodes.filter((n) => n.class_type === "LoadImage")).toHaveLength(2);
      for (const [slot, file] of audio.entries()) {
        const [loader] = h3[`ref_audios.ref_audio_${slot}`] as string[];
        expect(
          generator.inputs
            .get(String(graph[loader].inputs.audio))
            ?.equals(file),
        ).toBe(true);
      }
      expect(h3.prompt).not.toContain("speaks from");
      expect(h3.prompt).toContain(
        i
          ? "<Subject 2> (S3) says <d>[English] Where?</d> <Subject 1> (S2) says <d>[English] Here.</d> <Subject 2> (S3) says <d>[English] Sure?</d> Carla (S4) off-screen says <d>[English] Yes.</d>"
          : "Dee (S1) off-screen says <d>[English] Go!</d> <Subject 2> (S2) says <d>[English] Wait!</d>",
      );
      expect(h3.prompt).toContain(
        `<Audio 1> is the voice-timbre reference for <Subject 2> (S${i ? 3 : 2})`,
      );
      if (i) {
        expect(h3.prompt).toContain(
          "<Audio 2> is the voice-timbre reference for <Subject 1> (S2)",
        );
        expect(h3.prompt).toContain(
          "<Audio 3> is the voice-timbre reference for off-screen Carla (S4)",
        );
      }
    }
  } finally {
    await scene.stop();
  }
});

for (const [variant, expected] of [
  ["fourth", /Shot 2: .*3 voice references.*Alice.*Bob.*Dee.*Carla.*split/i],
  ["conflict", /Shot 2: .*Bob.*Carla.*S2.*relink/i],
  ["two slots", /Shot 2: .*Alice.*Bob.*Carla.*ComfyUI.*remove/i],
  ["missing file", /Shot 2: .*Carla.*Carla\.wav.*replace/i],
] as const) {
  test(`H3 conversation blocks the whole film on a later voice problem · ${variant}`, async ({
    page,
  }, info) => {
    const scene = await setup(page, info, ["Alice", "Bob", "Carla", "Dee"], 2);
    try {
      const { assets } = await conversation(
        page,
        scene,
        variant === "fourth" || variant === "conflict" ? variant : "normal",
      );
      if (variant === "two slots") scene.generator.faults.audioSlots = 2;
      if (variant === "missing file") {
        const project = new URL(page.url()).searchParams.get("project");
        if (!project) throw Error("Missing project");
        const path = info.outputPath(
          "library",
          project,
          "voices",
          `${assets[2].id}.wav`,
        );
        await rename(path, `${path}.missing`);
      }
      await scene.button("Check storyboard").click();
      await expect(
        page.getByLabel("Workflow check", { exact: true }),
      ).toContainText(expected);
      await scene.button("Render").click();
      await expect(scene.button("Render final now")).toBeDisabled();
      expect(scene.generator.submissions).toHaveLength(0);
    } finally {
      await scene.stop();
    }
  });
}

test("Character assignments must go through visible Cast at every scope", async ({
  page,
}, info) => {
  const { endpoint, images, button, stop } = await setup(page, info);
  try {
    const url = `${endpoint}/storyboard`;
    const board = await (await page.request.get(url)).json();
    const inputs = {
      references: [{ role: "Character", imageId: images[0].id }],
    };
    for (const fields of [
      { defaults: inputs },
      { scenes: { Station: inputs } },
      { shots: [{ ...blankShot(), prompt: "Look.", inputs }] },
    ]) {
      const result = await page.request.post(url, {
        data: { ...board, ...fields },
      });
      expect(result.status()).toBe(400);
      expect(await result.text()).toMatch(/Visible cast/i);
    }
    await button("Add shot").click();
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Reference overrides").selectOption("custom");
    await expect(page.getByLabel("Character input")).toHaveCount(0);
  } finally {
    await stop();
  }
});

test("a cutaway uses the selected shot view over film text only and keeps locked place guidance", async ({
  page,
}, info) => {
  const { endpoint, images, open, button, generator, stop } = await setup(
    page,
    info,
  );
  try {
    const entry = await (
      await page.request.post(new URL("/api/settings", endpoint).href, {
        data: {
          name: "Station",
          layout: "Two tracks",
          features: "Brass clock",
          images: {
            defaultId: "a",
            items: ["a", "b"].map((id, i) => ({
              id,
              description: i ? "Office" : "Station yard",
              removed: false,
              upload: {
                filename: "still.jpg",
                src:
                  "data:image/jpeg;base64," +
                  images[i + 1].data.toString("base64"),
              },
            })),
          },
        },
      })
    ).json();
    const pin = await (
      await page.request.post(`${endpoint}/settings`, { data: entry })
    ).json();
    await open([
      {
        ...blankShot(),
        duration: 5,
        profile: "h3-ref2va@1",
        prompt: "Rain at dawn.",
      },
      {
        ...blankShot(),
        duration: 5,
        profile: "h3-ref2va@1",
        prompt: "Rain at dusk.",
      },
    ]);
    const board = await (
      await page.request.get(`${endpoint}/storyboard`)
    ).json();
    await expect(
      await page.request.post(`${endpoint}/storyboard`, {
        data: {
          ...board,
          shots: [
            board.shots[0],
            {
              ...board.shots[1],
              settingId: pin.id,
              viewId: pin.setting.views[1].id,
            },
          ],
          filmSettings: [{ ...pin, preferredViewId: null }],
        },
      }),
    ).toBeOK();
    await page.reload();
    await button("Storyboard").click();
    const setting = page.getByLabel("Shot Setting", { exact: true });
    await expect(setting).toBeVisible();
    await setting.selectOption({ label: "Station" });
    await expect(page.getByText(/Film preference · Text only/)).toHaveCount(1);
    await page.getByLabel("Shot view").selectOption({ label: "Office" });
    await button("Lock shot").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 3",
    );
    entry.images.items[1].upload = {
      filename: "replacement.jpg",
      src: `data:image/jpeg;base64,${images[0].data.toString("base64")}`,
    };
    await expect(
      await page.request.post(new URL("/api/settings", endpoint).href, {
        data: { ...entry, layout: "Three tracks" },
      }),
    ).toBeOK();
    await page.reload();
    await button("Create").click();
    await button("Review update for Station").click();
    await button("Update Setting").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 4",
    );
    await page.reload();
    for (const i of [1, 2])
      generator.outputOverrides.set(i, footage("blue", 5, true));
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(2);
    const [graph, changed] = generator.submissions;
    const updated = changed["136"].inputs;
    expect(updated.prompt).toMatch(/Rain at dusk.*Three tracks/s);
    const [replacement] = updated["ref_images.ref_image_0"] as string[];
    expect(
      generator.inputs
        .get(String(changed[replacement].inputs.image))
        ?.equals(images[0].data),
    ).toBe(true);
    const h3 = graph["136"].inputs;
    expect(h3.prompt).toMatch(
      /Rain at dawn.*Station.*Two tracks.*Brass clock/s,
    );
    const [node] = h3["ref_images.ref_image_0"] as string[];
    expect(
      generator.inputs
        .get(String(graph[node].inputs.image))
        ?.equals(images[2].data),
    ).toBe(true);
    expect(h3["ref_images.ref_image_1"]).toBeUndefined();
    await button("Storyboard").click();
    await button("Unlock shot").click();
    await expect(
      page.getByLabel("Shot view").locator("option:checked"),
    ).toHaveText("Office");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 5",
    );
  } finally {
    await stop();
  }
});
test("a text-only Setting leaves the H3 Setting input available for a prop", async ({
  page,
}, info) => {
  const { endpoint, images, button, generator, stop } = await setup(
    page,
    info,
    [],
  );
  try {
    const entry = await (
      await page.request.post(new URL("/api/settings", endpoint).href, {
        data: { name: "Station", layout: "Two tracks" },
      })
    ).json();
    const pin = await (
      await page.request.post(`${endpoint}/settings`, { data: entry })
    ).json();
    const board = await (
      await page.request.get(`${endpoint}/storyboard`)
    ).json();
    await expect(
      await page.request.post(`${endpoint}/storyboard`, {
        data: {
          ...board,
          filmSettings: [pin],
          shots: [
            {
              ...blankShot(),
              profile: "h3-ref2va@1",
              duration: 5,
              prompt: "Hold on the brass clock.",
              settingId: pin.id,
              viewId: null,
            },
          ],
        },
      }),
    ).toBeOK();
    await page.reload();
    await button("Storyboard").click();
    const choose = button("Choose setting for shot 1");
    await expect(choose).toBeVisible();
    await choose.click();
    await button("signal-box.jpg").click();
    await button("Use as setting").click();
    await expect(choose).toContainText("signal-box.jpg");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await page.reload();
    generator.outputOverrides.set(1, footage("blue", 5, true));
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(1);
    const [graph] = generator.submissions;
    const inputs = graph["136"].inputs;
    expect(inputs.prompt).toContain("Two tracks");
    const [node] = inputs["ref_images.ref_image_0"] as string[];
    expect(
      generator.inputs
        .get(String(graph[node].inputs.image))
        ?.equals(images[2].data),
    ).toBe(true);
  } finally {
    await stop();
  }
});

test("legacy two-shot keeps its original prompt and has no inferred positions", async ({
  page,
}, info) => {
  const { generator, open, stop } = await setup(page, info);
  try {
    generator.outputOverrides.set(1, footage("blue", 5, true));
    await open([
      {
        ...blankShot(),
        duration: 5,
        profile: "h3-ref2va@1",
        prompt: "Hold a wide two-shot.",
        action: "Conversation",
        cast: [{ memberId: "Bob" }, { memberId: "Alice" }],
      },
    ]);
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(1);
    const prompt = String(generator.submissions[0]["136"].inputs.prompt);
    expect(prompt).toContain("Hold a wide two-shot.");
    expect(prompt).not.toMatch(/screen (left|right)/i);
  } finally {
    await stop();
  }
});
