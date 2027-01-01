import { recording } from "./recording.ts";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { expect, test as base } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio, generateFilm } from "./studio.ts";
import { footage, numberedTake } from "./footage.ts";
import { playFilm } from "./cyclist.ts";

type Request = {
  profiles?: { id: string }[];
  filmSettings?: { settingId: string }[];
  references?: { id: string; assetId: string }[];
  cast?: { id: string; portraitIds: string[] }[];
  stage: string;
  beats: { action: string; profile: string; duration: number }[];
};

const test = base.extend<{
  fixedIntervals: boolean;
  whisper: boolean;
  studio: {
    generator: Awaited<ReturnType<typeof startGenerator>>;
    reply: (request: Request) => unknown;
  };
}>({
  fixedIntervals: [true, { option: true }],
  whisper: [false, { option: true }],
  studio: async ({ page, whisper, fixedIntervals }, use, info) => {
    const generator = await startGenerator(info.outputPath("generator"));
    const studio = { generator, reply: (_request: Request): unknown => ({}) };
    const planner = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      const context = JSON.parse(JSON.parse(body).messages.at(-1).content);
      const content = JSON.stringify(studio.reply(context));
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
    planner.listen(0, "127.0.0.1");
    await once(planner, "listening");
    const addr = planner.address();
    if (!addr || typeof addr === "string") throw Error("Missing address");
    const app = await startStudio(info.outputPath("library"), generator.url, {
      FILMMAKER_PLANNER_BASE_URL: `http://127.0.0.1:${addr.port}/v1`,
      FILMMAKER_WHISPER_CLI: whisper
        ? path.resolve("tests/whisper-fixture.mjs")
        : "",
      FILMMAKER_WHISPER_MODEL: whisper
        ? path.resolve("tests/whisper-fixture.mjs")
        : "",
    });
    try {
      await page.goto(app.url);
      await page.getByLabel("Project name").fill("Delivery");
      if (fixedIntervals) await page.getByLabel("Full H3 takes").uncheck();
      await page.getByRole("button", { name: "Create project" }).click();
      await page
        .getByRole("button", { name: "Storyboard", exact: true })
        .click();
      await page.getByRole("button", { name: "Manage images" }).click();
      await page
        .getByLabel("Import reference")
        .setInputFiles(path.resolve("examples/cyclist/signal-box.jpg"));
      await expect(page.getByLabel("Reference name")).toHaveValue(
        "signal-box.jpg",
      );
      await page.getByRole("button", { name: "Close images" }).click();
      await use(studio);
    } finally {
      await app.stop();
      await generator.stop();
      planner.close();
    }
  },
});

test("a silent Wan workflow cannot deliver the courier's quoted line", async ({
  page,
  studio,
}) => {
  await page.getByLabel("Project workflow").selectOption("wan-text@1");
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill("A courier tells a watchmaker “This is yours,” then leaves.");
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /This is yours,.*silent.*H3/i }),
  ).toBeVisible();
  expect(studio.generator.submissions).toEqual([]);
});

const actions = [
  "unlocks the door",
  "hands over the box",
  "leaves",
  "opens the box",
];
const deliveries = [
  {
    line: 1,
    shot: 1,
    speaker: "Courier",
    language: "English",
    offScreen: false,
  },
  {
    line: 2,
    shot: 2,
    speaker: "Courier",
    language: "English",
    offScreen: false,
  },
  {
    line: 3,
    shot: 3,
    speaker: "Watchmaker",
    language: "French",
    offScreen: true,
  },
];
function propose({ stage, beats }: Request) {
  if (stage === "outline")
    return {
      facts: "Delivery at dusk",
      deliveries,
      beats: actions.map((action, i) => ({
        state:
          i === 1 || i === 3
            ? [
                {
                  subject: "Box",
                  attribute: "owner",
                  start: i === 1 ? "courier" : "",
                  change: i === 1 ? "changes hands" : "",
                  end: i === 1 ? "watchmaker" : "",
                  reason: "",
                },
              ]
            : [],
        action,
        duration: 5,
        profile: i === 0 ? "wan-text@1" : "h3-ref2va@1",
        ambience: i === 1 ? "Soft rain" : "",
        silence: i === 0 || i === 3,
      })),
    };
  if (stage === "verify") return { issues: [] };
  return {
    shots: beats.map(({ action, profile, duration }) => ({
      action,
      profile,
      duration,
      subjects: "The courier",
      sound: "Footsteps",
      framing: "Wide",
      continuity: "Cut",
      dialogue: "",
      startState: "Dusk",
      endState: "Dusk",
      inputs: null,
      continuation: null,
      scene: null,
      id: null,
      prompt:
        profile === "wan-text@1"
          ? action
          : {
              references: [
                {
                  imageId: "ref1",
                  role: "Setting",
                  description: "a workshop",
                  retention: "fully_preserved",
                  preserve: "Keep the window.",
                },
              ],
              style: "Realism",
              summary: "Delivery at <Subject 1>.",
              description: `At <Subject 1> the courier ${action}.`,
              soundscape: "soft   rain. Footsteps. Knock. Knock.",
              music: "Strings",
            },
    })),
  };
}

test("matching a duplicate speaker reconciles the timed cue before acceptance", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Cast").click();
  await button("Create film-only character").click();
  await page.getByRole("dialog").getByLabel("Name").fill("Courier");
  await page.getByLabel("Voice number").fill("1");
  await button("Add member").click();
  await button("Close Cast").click();
  await page.getByLabel("Project workflow").selectOption("");
  await button("Plan from a brief").click();
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill("A courier says “Yours,” then “Take it.”");
  studio.reply = (request) => {
    const result = propose(request);
    if (!result.beats) return result;
    return {
      ...result,
      additions: [{ id: "copy", name: "courier" }],
      deliveries: deliveries.slice(0, 2).map((line, i) => ({
        ...line,
        memberId: i ? "copy" : request.cast?.[0]?.id,
      })),
    };
  };
  await button("Plan timed beats").click();
  await page.getByLabel("Match courier").selectOption({ label: "Courier" });
  await expect(button("Use this plan")).toBeDisabled();
  await expect(page.getByRole("alert")).toContainText(/S2.*S1/);
  await button("Match and use S1").click();
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.getByRole("button", { name: /^2\. hands over/i }).click();
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    /Courier \(S1\).*Yours,.*Courier \(S1\).*Take it\./,
  );
  await button("Lock shot").click();
  await button("Create").click();
  await button("Plan timed beats").click();
  await expect(page.getByLabel("Shot changes")).toContainText(
    /Courier \(S1\).*Yours,.*Courier \(S1\).*Take it\./s,
  );
});
test("Plan shots builds H3 speech for the classroom from the exact scenario lines", async ({
  page,
  studio,
}) => {
  const scenario =
    'A student approaches her teacher in a classroom. She says "I need to get a top grade this year." The teacher replies "Then you will need to work harder". The student storms out of the classroom.';
  const lines = [
    "I need to get a top grade this year.",
    "Then you will need to work harder",
  ];
  const actions = [
    "approaches her teacher",
    "asks about her grade",
    "replies to the student",
    "storms out",
  ];
  const requests: Request[] = [];
  studio.reply = (request) => {
    requests.push(request);
    const { shots } = propose({
      stage: "shots",
      beats: actions.map((action) => ({
        action,
        profile: "h3-ref2va@1",
        duration: 5,
      })),
    });
    if (!shots) throw Error("Expected shots");
    for (const [i, shot] of shots.entries()) {
      shot.dialogue = lines[i - 1] ?? "";
      shot.subjects = i === 2 ? "Teacher" : "Student";
      if (typeof shot.prompt !== "string") {
        shot.prompt.references[0].description = "a classroom";
        shot.prompt.summary = "A conversation at <Subject 1>.";
        shot.prompt.description = `In <Subject 1> the ${shot.subjects} ${shot.action}.`;
      }
    }
    if (requests.length === 1) return { shots };
    for (const shot of shots) shot.dialogue = "";
    return {
      shots,
      deliveries: [
        { ...deliveries[0], speaker: "Student", shot: 2 },
        { ...deliveries[1], speaker: "Teacher", shot: 3 },
      ],
    };
  };
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("Project workflow").selectOption("h3-ref2va@1");
  await button("Plan from a brief").click();
  await page.getByLabel("Scenario").fill(scenario);
  await button("Plan shots").click();
  await expect(button("Use this plan")).toBeVisible();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toMatchObject({
    repair: { problem: expect.stringContaining("deliveries") },
    lines: lines.map((text, i) => ({ line: i + 1, text })),
  });
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await page.reload();
  for (const [i, speaker] of ["Student", "Teacher"].entries()) {
    await page
      .getByRole("button", { name: new RegExp(actions[i + 1]) })
      .click();
    await expect(page.getByLabel("Shot dialogue")).toHaveValue(lines[i]);
    const prompt = await page
      .getByLabel("Render prompt", { exact: true })
      .inputValue();
    expect(prompt).toContain(`${speaker} (S${i + 1})`);
    expect(prompt.match(/<d>.*?<\/d>/g)).toEqual([
      `<d>[English] ${lines[i]}</d>`,
    ]);
  }
});

test("Plan shots links recorded library speakers when the planner omits Cast IDs", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const origin = new URL(page.url()).origin;
  const people = ["Alice", "Bob"];
  const samples = [recording("wav"), recording("wav", 1, 660)];
  for (const [i, name] of people.entries()) {
    const filename = `${name.toLowerCase()}.png`;
    await expect(
      await page.request.post(`${origin}/api/characters`, {
        data: {
          name,
          voiceChange: {
            filename: `${name}.wav`,
            base64: samples[i].buffer.toString("base64"),
          },
          images: {
            defaultId: name,
            items: [
              {
                id: name,
                description: name,
                removed: false,
                upload: {
                  filename,
                  src: `data:image/png;base64,${(await readFile(`examples/cast/${filename}`)).toString("base64")}`,
                },
              },
            ],
          },
        },
      }),
    ).toBeOK();
  }
  await expect(
    await page.request.post(`${origin}/api/settings`, {
      data: { name: "Station" },
    }),
  ).toBeOK();
  await button("Create").click();
  const dialog = page.getByRole("dialog");
  await button("Choose characters").click();
  for (const name of people)
    await dialog.getByRole("button", { name: new RegExp(name) }).click();
  await button("Add 2 characters").click();
  await button("Choose settings").click();
  await dialog.getByRole("button", { name: /Station/ }).click();
  await button("Add 1 setting").click();
  await expect(dialog).toBeHidden();
  await page
    .getByLabel("Scenario")
    .fill(
      'Alice and Bob meet at the station.\n[Bob]: "Ready?"\n[Alice]: "Yes."',
    );
  studio.reply = (request) => {
    const shot = propose({
      ...request,
      stage: "shots",
      beats: [
        { action: "meet at the station", profile: "h3-ref2va@1", duration: 5 },
      ],
    }).shots?.[0];
    return {
      shots: [
        {
          ...shot,
          subjects: "Alice and Bob",
          settingId: request.filmSettings?.[0].settingId,
          cast: request.cast?.map((m) => ({ memberId: m.id })),
          prompt: {
            style: "Realism",
            soundscape: "Footsteps",
            music: "None",
            summary: "Two people meet.",
            description: "<Subject 1> and <Subject 2> meet at the station.",
            references: request.cast?.map((m, i) => ({
              imageId: request.references?.find(
                (r) => r.assetId === m.portraitIds[0],
              )?.id,
              role: "Character",
              description: people[i],
              retention: "fully_preserved",
              preserve: "Keep facial features.",
            })),
          },
        },
      ],
      deliveries: ["Bob", "Alice"].map((speaker, i) => ({
        ...deliveries[i],
        shot: 1,
        speaker,
        memberId: null,
      })),
    };
  };
  await expect(button("Plan shots")).toBeEnabled();
  await button("Plan shots").click();
  await expect(button("Use this plan")).toBeVisible();
  await page.getByRole("button", { name: /Shot 1 render prompt/ }).click();
  const prompt = await page
    .getByRole("region", { name: "Proposed prompt" })
    .locator(".prompt-text")
    .innerText();
  expect(prompt).toMatch(
    /subject_definitions:.*<Audio 1>.*<Audio 2>.*summary: \[reference generation \+ audio reference\].*retention_analysis:.*<Audio 1>: reference.*<Audio 2>: reference/s,
  );
  expect(prompt).toContain("Use <Audio 1> for S1's vocal timbre.");
  expect(prompt.split("overall_soundscape:")[1]).not.toMatch(/timbre|<Audio/);
  await button("Use this plan").click();
  await expect(page.getByText(/Bob · S1 · <Audio 1> · Bob.wav/)).toBeVisible();
  await expect(
    page.getByText(/Alice · S2 · <Audio 2> · Alice.wav/),
  ).toBeVisible();
  const editor = page.getByLabel("Render prompt", { exact: true });
  await expect(editor).toHaveValue(prompt);
  await button("Expand editor for shot 1").click();
  const manual = prompt
    .replace("Two people meet.", "Two people meet in soft light.")
    .replace("retain only the vocal timbre", "keep the quiet vocal timbre");
  expect(manual).not.toBe(prompt);
  await editor.fill(manual);
  await button("Close editor").click();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 2",
  );
  await page.reload();
  await button("Storyboard").click();
  await expect(editor).toHaveValue(manual);
  await expect(page.getByText(/References changed/)).toHaveCount(0);
  const { generator } = studio;
  generator.outputOverrides.set(1, footage("blue", 5, true));
  await generateFilm(page);
  await expect
    .poll(() => generator.submissions.length, { timeout: 60000 })
    .toBe(1);
  const graph = generator.submissions[0];
  const inputs = graph["136"].inputs;
  expect(inputs.prompt).toBe(manual);
  for (const [i, sample] of samples.reverse().entries()) {
    const [node] = inputs[`ref_audios.ref_audio_${i}`] as string[];
    expect(
      generator.inputs
        .get(String(graph[node].inputs.audio))
        ?.equals(sample.buffer),
    ).toBe(true);
    expect(inputs.prompt).toContain(
      `<Audio ${i + 1}> is the voice-timbre reference for <Subject ${2 - i}> (S${i + 1})`,
    );
  }
  await expect(page.getByLabel("Film job")).toContainText(/ready/i, {
    timeout: 60000,
  });
  await button("Storyboard").click();
  // The same two cast members and wording can now point to different pictures.
  await button("Reverse input order").click();
  await expect(page.getByText(/References changed\. Review/)).toBeVisible();
  await expect(editor).toHaveValue(manual);
  await button("Reverse input order").click();
  await expect(page.getByText(/References changed\. Review/)).toHaveCount(0);
  await page.getByLabel("Speaker · Ready?").selectOption("");
  await expect(page.getByText(/References changed\. Review/)).toBeVisible();
  await expect(editor).toHaveValue(manual);
  await button("Render").click();
  await expect(page.getByText(/References changed for shot 1/)).toBeVisible();
  await button("Storyboard").click();
  await page.getByText("Compare automatic prompt").click();
  await expect(page.locator(".prompt-mode .prompt-text")).not.toContainText(
    "<Audio 2>",
  );
  await button("Keep my prompt").click();
  await expect(page.getByText(/References changed\. Review/)).toHaveCount(0);
  await expect(editor).toHaveValue(manual);
  await button("Reset to automatic").click();
  await expect(editor).not.toHaveValue(/<Audio 2>|quiet vocal timbre/);
  await expect(editor).toHaveValue(/<Audio 1>.*\(S2\)/s);
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 3",
  );
  await page.reload();
  await button("Storyboard").click();
  await expect(editor).not.toHaveValue(/<Audio 2>|quiet vocal timbre/);
  await expect(button("Reset to automatic")).toHaveCount(0);
});
test("Plan shots keeps H3 picture numbers separate from classroom speakers", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Manage images").click();
  await page
    .getByLabel("Import reference")
    .drop({ files: ["examples/cast/alice.png", "examples/cast/bob.png"] });
  await button("bob.png").waitFor();
  await button("Close images").click();
  await button("Cast").click();
  const sample = recording("wav");
  for (const [name, image] of [
    ["Woman", "alice.png"],
    ["Professor", "bob.png"],
  ]) {
    await button("Create film-only character").click();
    await page.getByRole("dialog").getByLabel("Name").fill(name);
    await button(image).click();
    await page.getByLabel("Default portrait").selectOption({ label: image });
    if (name === "Woman") {
      await page
        .getByLabel("Upload voice reference for Woman")
        .setInputFiles(sample);
      await expect(page.getByRole("dialog")).toContainText("sample.wav");
    }
    await button("Add member").click();
  }
  await button("Close Cast").click();
  await button("Plan from a brief").click();
  const scenario = `Woman approaches Professor, a middle-aged man with grey hair.
[Woman]: "I really need to get a top grade in this class."
Professor looks away, then turns back towards Woman.
[Professor]: "Then you will have to work harder."
[Woman]: "Annoying!"
Woman walks away.`;
  await page.getByLabel("Scenario").fill(scenario);
  const speakers = ["Woman", "Professor", "Woman"];
  let ambiguous = true;
  studio.reply = (request) => {
    const actions = [
      "Woman approaches Professor",
      "Professor looks away, then turns back towards Woman",
      "Woman walks away",
    ];
    const { shots } = propose({
      ...request,
      stage: "shots",
      beats: actions.map((action) => ({
        action,
        profile: "h3-ref2va@1",
        duration: 6,
      })),
    });
    return {
      deliveries: speakers.map((speaker, i) => ({
        ...deliveries[i],
        speaker,
        shot: i + 1,
        language: "English",
        offScreen: i === 2,
        memberId: request.cast?.[i % 2].id,
      })),
      shots: shots?.map((shot, i) => {
        const member = request.cast?.[i % 2];
        const imageId = request.references?.find(
          (r) => r.assetId === member?.portraitIds[0],
        )?.id;
        const second = i === 1;
        return {
          ...shot,
          subjects: speakers[i],
          cast:
            i === 0
              ? request.cast?.map((m) => ({ memberId: m.id }))
              : [{ memberId: member?.id, principal: true }],
          prompt: {
            style: "Realism",
            soundscape: "Footsteps",
            music: "None",
            references: [
              {
                role: "Character",
                imageId,
                description: speakers[i],
                retention: "fully_preserved",
                preserve: "Keep facial features.",
              },
              ...(i === 0
                ? [
                    {
                      role: "Character",
                      imageId: request.references?.find(
                        (r) => r.assetId === request.cast?.[1]?.portraitIds[0],
                      )?.id,
                      description: "Professor",
                      retention: "fully_preserved",
                      preserve: "Grey hair.",
                    },
                  ]
                : []),
            ],
            summary: second ? "<Subject 2> looks away." : shot.action,
            description:
              second && ambiguous
                ? "<Subject 1> looks at <Subject 2>."
                : i === 0
                  ? "<Subject 1> approaches <Subject 2>."
                  : shot.action.replace(speakers[i], "<Subject 1>") +
                    (second ? ". [Speech] He waits." : ""),
          },
        };
      }),
    };
  };
  await button("Plan shots").click();
  const failure = page.getByRole("alert");
  await expect(failure).toContainText("Plan shots failed");
  await expect(failure).toContainText("Proposed shot 2");
  await expect(failure).toContainText("only one reference image");
  await expect(page.getByLabel("Scenario")).toHaveValue(scenario);
  ambiguous = false;
  await button("Plan shots").click();
  await button("Use this plan").click();
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    /<Subject 1> is Woman in <Picture 1>\.\s+<Subject 2> is Professor in <Picture 2>/,
  );
  await page.getByRole("button", { name: /2\. Professor looks away/ }).click();
  const prompt = await page
    .getByLabel("Render prompt", { exact: true })
    .inputValue();
  expect(prompt).toContain("<Subject 1> is Professor in <Picture 1>");
  expect(prompt).toContain(
    "summary: [reference generation] Professor looks away, then turns back towards Woman",
  );
  expect(prompt).not.toContain("<Subject 2>");
  expect(prompt).toContain(
    "<Subject 1> (S2) says <d>[English] Then you will have to work harder.</d>",
  );
  expect(prompt).toMatch(
    /turns back towards Woman\. <Subject 1> .*<\/d> He waits\./,
  );
  await page.getByRole("button", { name: /3\. Woman walks away/ }).click();
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    /Annoying!<\/d> <Subject 1> walks away/,
  );
  await expect(
    page.getByLabel("Off-screen speaker · Annoying!").locator("option:checked"),
  ).toHaveText("Woman");
  await expect(
    page.getByText("Woman · S1 · <Audio 1> · sample.wav"),
  ).toBeVisible();
  await page.reload();
  await button("Storyboard").click();
  await page.getByRole("button", { name: /1\. Woman approaches/ }).click();
  await expect(
    page.getByText("Woman · S1 · <Audio 1> · sample.wav"),
  ).toBeVisible();
  const { generator } = studio;
  const clip = footage("blue", 6, true);
  for (const i of [1, 2, 3]) generator.outputOverrides.set(i, clip);
  await generateFilm(page);
  await expect
    .poll(() => generator.submissions.length, { timeout: 60000 })
    .toBe(3);
  for (const [i, graph] of generator.submissions.entries()) {
    const nodes = Object.values(graph);
    const audio = nodes.find((n) => n.class_type === "LoadAudio");
    if (i === 1) {
      expect(audio).toBeUndefined();
      continue;
    }
    expect(
      generator.inputs.get(String(audio?.inputs.audio))?.equals(sample.buffer),
    ).toBe(true);
    const h3 = nodes.find((n) => n.class_type === "MiniMaxH3ReferenceToVideo");
    expect(h3?.inputs.prompt).toContain(
      i === 2 ? "off-screen Woman (S1)" : "for <Subject 1> (S1)",
    );
  }
});

test("three scenes keep quoted dialogue in order through planning and reload", async ({
  page,
  studio,
}) => {
  const scenario = [
    "At the gate, the courier unlocks the door and says “Ready?”",
    'Inside the workshop, the watchmaker hands over the box and replies "Yes."',
    "On the platform, the courier leaves and calls “Ready?”",
    "The watchmaker opens the box in silence.",
  ].join("\n");
  let outline: Request | undefined;
  studio.reply = (request) => {
    const result = propose(request);
    if (result.beats) {
      outline = request;
      result.beats[0].profile = "h3-ref2va@1";
      result.beats[0].silence = false;
      result.deliveries = [
        deliveries[0],
        { ...deliveries[1], speaker: "Watchmaker" },
        { ...deliveries[0], line: 3, shot: 3 },
      ];
    }
    return result;
  };
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("Project workflow").selectOption("");
  await button("Plan from a brief").click();
  await page.getByLabel("Scenario").fill(scenario);
  await page.getByText("Planning options", { exact: true }).click();
  await button("Plan timed beats").click();
  const review = page.getByRole("region", { name: "Proposed changes" });
  await expect(review).toContainText(/Shot 1.*Courier.*Ready\?/);
  await expect(review).toContainText(/Shot 2.*Watchmaker.*Yes\./);
  await expect(review).toContainText(/Shot 3.*Courier.*Ready\?/);
  expect(outline).toMatchObject({
    brief: { scenario },
    lines: [
      { line: 1, text: "Ready?" },
      { line: 2, text: "Yes." },
      { line: 3, text: "Ready?" },
    ],
  });
  expect(outline).not.toHaveProperty("brief.dialogue");
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await page.reload();
  for (const [i, line] of ["Ready?", "Yes.", "Ready?"].entries()) {
    await page
      .getByRole("button", {
        name: new RegExp(`^${i + 1}\\. ${actions[i]}`),
      })
      .click();
    await expect(page.getByLabel("Shot dialogue")).toHaveValue(line);
  }
  await button("Create").click();
  await expect(page.getByLabel("Scenario")).toHaveValue(scenario);
});

test.describe("full takes", () => {
  test.use({ fixedIntervals: false });
  test("a mixed film keeps sound beyond the H3 target and uses five seconds of Wan", async ({
    page,
    studio,
  }) => {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    studio.reply = (request) => {
      const reply = propose(request);
      if (reply.beats) reply.beats[0].duration = 1;
      return reply;
    };
    await page.getByLabel("Project workflow").selectOption("");
    await button("Plan from a brief").click();
    await page.getByText("Planning options", { exact: true }).click();
    await page
      .getByLabel("Scenario")
      .fill("A courier repeats “Mine!” “Mine!” A voice replies “No.”");
    await button("Plan timed beats").click();
    await button("Use this plan").click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      "Saved revision 1",
    );
    await page.reload();
    await expect(page.getByLabel("Wan duration (seconds)")).toHaveValue("5");
    const { generator } = studio;
    generator.outputOverrides.set(1, footage("blue", 81 / 16, false));
    generator.outputOverrides.set(2, footage("red", 124 / 24, true));
    // A recovered take can run longer than the requested frame count.
    generator.outputOverrides.set(3, footage("blue", 6, true));
    generator.outputOverrides.set(4, footage("red", 124 / 24, "silent"));
    await page.getByText("Film format", { exact: true }).click();
    await page.getByLabel("Film frame rate").fill("24");
    await generateFilm(page);
    await button("Review & export").click();
    const player = page.getByLabel("Film player");
    await expect(player).toBeVisible({ timeout: 60000 });
    expect(generator.submissions[0]["7"].inputs.length).toBe(81);
    expect(
      generator.submissions.slice(1).map((g) => g["136"].inputs.length),
    ).toEqual([124, 124, 124]);
    const result = await player.evaluate(async (v: HTMLVideoElement) => {
      const ctx = new AudioContext();
      try {
        const audio = await ctx.decodeAudioData(
          await (await fetch(v.src)).arrayBuffer(),
        );
        // The second speaking take extends past 15 seconds in the film.
        const tail = audio
          .getChannelData(0)
          .slice(15.8 * audio.sampleRate, 16 * audio.sampleRate);
        return [v.duration, tail.some((s) => Math.abs(s) > 0.01)];
      } finally {
        await ctx.close();
      }
    });
    expect(result[0]).toBeCloseTo((120 + 124 + 144 + 124) / 24, 2);
    expect(result[1]).toBe(true);
  });
});

test("repair a Wan assignment, retain repeats and an off-screen speaker across a replan and submit timed speech", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  studio.reply = propose;
  await page.getByLabel("Project workflow").selectOption("");
  await button("Plan from a brief").click();
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      'In soft rain, a courier tells a watchmaker “This is yours,” then repeats "This is yours," and leaves. The watchmaker replies off screen in French, “Merci beaucoup !” End in complete silence.',
    );
  for (let revision = 1; revision <= 2; revision++) {
    if (revision === 2)
      studio.reply = (request) => {
        const result = propose(request);
        if (result.deliveries)
          result.deliveries = result.deliveries.map((d) => ({
            ...d,
            language: "German",
            speaker: "Visitor",
            offScreen: false,
          }));
        return result;
      };
    await button("Plan timed beats").click();
    const review = page.getByRole("region", { name: "Proposed changes" });
    await expect(review).toContainText(
      /Shot 2.*0.25–1.45 s.*Courier.*This is yours,/,
    );
    await expect(review).toContainText(
      /Shot 2.*1.7–2.9 s.*Courier.*This is yours,/,
    );
    await expect(review).toContainText(
      /Shot 3.*off.screen.*French.*Merci beaucoup !/,
    );
    await expect(review.getByRole("alert")).toHaveCount(0);
    await button("Use this plan").click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      `Saved revision ${revision}`,
    );
    await page.reload();
    if (revision === 1) {
      await button("Create").click();
      await page.getByText("Planning options", { exact: true }).click();
    }
  }
  const { generator } = studio;
  for (let i = 1; i <= 4; i++)
    generator.outputOverrides.set(
      i,
      footage("blue", i === 2 ? 10 : 5, i !== 1),
    );
  await generateFilm(page);
  await expect
    .poll(() => generator.submissions.length, { timeout: 60000 })
    .toBe(4);
  const [wan, first, second, last] = generator.submissions;
  expect(wan["5"].inputs.text).not.toContain("This is yours");
  const speech = String(first["136"].inputs.prompt);
  expect(speech.split("overall_soundscape:")[0]).toContain(
    "Box owner starts as courier, changes hands, ends as watchmaker.",
  );
  expect(last["136"].inputs.prompt).toMatch(
    /Box owner is watchmaker\.\s+overall_soundscape:/,
  );
  expect(speech.match(/<d>\[English\] This is yours,<\/d>/g)).toHaveLength(2);
  expect(speech).not.toMatch(/speaks from|0\.25|1\.45|2\.9 seconds/);
  expect(speech).toMatch(
    /Courier \(S1\) says .*<\/d> At <Subject 1> the courier hands over the box/,
  );
  expect(second["136"].inputs.prompt).toMatch(
    /Watchmaker \(S2\).*off.screen.*<d>\[French\] Merci beaucoup !<\/d>/,
  );
  expect(last["136"].inputs.prompt).not.toContain("<d>");
  for (const graph of [first, second]) {
    const sound = String(graph["136"].inputs.prompt).split(
      "overall_soundscape:",
    )[1];
    expect(sound).toContain("Soft rain. Footsteps. Knock. Knock.");
    expect(sound.match(/rain/gi)).toHaveLength(1);
    expect(sound).toContain("non_diegetic_music: Strings");
    expect(sound).not.toMatch(/This is yours|Merci|<d>|Box owner/);
  }
  expect(last["136"].inputs.prompt).toMatch(
    /overall_soundscape: .*silence.*\s+non_diegetic_music: None/i,
  );
  expect(last["136"].inputs.prompt).not.toMatch(/Footsteps|Strings|rain/);
  await playFilm(page);
  await page.getByLabel("Review shot").selectOption({ index: 1 });
  await page.getByLabel("Source offset (frames)").fill("16");
  await button("Apply source offset").click();
  await expect(
    page.getByText(/Shot 2.*This is yours,.*0.25–1.45.*selected interval/),
  ).toBeVisible();
  await page.getByLabel("Trim end (frames)").fill("48");
  await button("Apply trims").click();
  await expect(
    page.getByText(/Shot 2.*This is yours,.*1.7–2.9.*selected interval/),
  ).toBeVisible();
  expect(generator.submissions).toHaveLength(4);
});

test("audio review locates missing and partial lines in the cut and plays both sides of the join", async ({
  page,
  studio,
}, info) => {
  studio.reply = propose;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("Project workflow").selectOption("");
  await button("Plan from a brief").click();
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "A courier says “This is yours,” twice. “This is yours,” and a watchmaker replies “Merci beaucoup !”",
    );
  await button("Plan timed beats").click();
  await button("Use this plan").click();
  const { generator } = studio;
  generator.outputOverrides.set(1, footage("blue", 5, false));
  generator.outputOverrides.set(
    2,
    await numberedTake(info.outputPath("n.mp4")),
  );
  generator.outputOverrides.set(3, footage("blue", 5, true));
  generator.outputOverrides.set(4, footage("red", 5, true));
  await generateFilm(page);
  await button("Review cut").click({ timeout: 60000 });
  await button("Check audio").click();
  const review = page.getByRole("region", { name: "Audio review" });
  await expect(review).toContainText("Needs attention");
  await expect(review).toContainText(
    /5.25–6.45 s.*Courier.*English.*This is yours,.*missing.*silent/i,
  );
  await expect(review).toContainText(/6.70–7.90 s.*This is yours,.*truncated/i);
  await expect(review).toContainText(
    /10.25–11.05 s.*Watchmaker.*off-screen.*French.*Merci.*verify.*speaker/i,
  );
  await expect(review).toContainText(
    /15.00–20.00 s.*silence.*unexpected sound/i,
  );
  await expect(review).toContainText(/0.00–5.00 s.*silence.*confirmed/i);
  await expect(review).toContainText(/10.00 s.*level jump/i);
  await button("Play join 2–3").click();
  await expect
    .poll(() =>
      page
        .getByLabel("Film player")
        .evaluate(
          (v: HTMLVideoElement) =>
            !v.paused && v.currentTime >= 9 && v.currentTime < 11,
        ),
    )
    .toBeTruthy();
  await page.getByText("Adjust sound", { exact: true }).click();
  await page.getByLabel("Mix shot").selectOption("1");
  await expect(page.getByLabel("Short fade")).toHaveCount(0);
  await page.getByLabel("Mix shot").selectOption("3");
  await expect(
    page.getByRole("button", { name: "Mute for intentional silence" }),
  ).toBeVisible();
  const player = page.getByLabel("Film player");
  const prior = await player.getAttribute("src");
  await button("Mute for intentional silence").click();
  await expect(player).not.toHaveAttribute("src", prior ?? "", {
    timeout: 60000,
  });
  await button("Check audio").click();
  await expect(review).toContainText(/15.00–20.00 s.*silence confirmed/i);
  await page.getByLabel("Review shot").selectOption({ index: 1 });
  await page.getByLabel("Source offset (frames)").fill("4");
  const muted = await player.getAttribute("src");
  await button("Apply source offset").click();
  await expect(player).not.toHaveAttribute("src", muted ?? "", {
    timeout: 60000,
  });
  await page.getByText("Adjust sound", { exact: true }).click();
  await page.getByLabel("Mix shot").selectOption("1");
  await page.getByLabel("Gain (dB)").fill("3");
  const shifted = await player.getAttribute("src");
  await button("Apply sound").click();
  await expect(player).not.toHaveAttribute("src", shifted ?? "", {
    timeout: 60000,
  });
  await button("Check audio").click();
  await expect(review).toContainText(/6.45–7.65 s.*truncated/i);
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download film" }).click();
  const exportPath = info.outputPath("mix.mp4");
  await (await download).saveAs(exportPath);
  const samples = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      exportPath,
      "-ac",
      "1",
      "-ar",
      "8000",
      "-f",
      "s16le",
      "pipe:1",
    ],
    { timeout: 60000 },
  );
  const marker = [];
  for (let i = 0; i < samples.length; i += 2)
    if (Math.abs(samples.readInt16LE(i)) > 14000) marker.push(i / 16000);
  expect(marker[0]).toBeCloseTo(7.25, 2);
  expect(marker.at(-1)).toBeCloseTo(7.5, 2);
  expect(generator.submissions).toHaveLength(4);
});

test.describe("local transcription", () => {
  test.use({ whisper: true });
  test("compare each audible line to its own local transcript and retain uncertain speaker evidence", async ({
    studio,
    page,
  }, info) => {
    studio.reply = propose;
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Project workflow").selectOption("");
    await button("Plan from a brief").click();
    await page.getByText("Planning options", { exact: true }).click();
    await page
      .getByLabel("Scenario")
      .fill(
        "The courier says “This is yours,” “This is yours,” and hears “Merci beaucoup !”",
      );
    await button("Plan timed beats").click();
    await button("Use this plan").click();
    studio.generator.outputOverrides.set(1, footage("blue", 5, false));
    studio.generator.outputOverrides.set(
      2,
      execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          "color=c=blue:s=128x80:r=24:d=5",
          "-f",
          "lavfi",
          "-i",
          "aevalsrc='0.25*sin(2*PI*if(lt(t,1.6),130,260)*t)':s=48000:d=5",
          "-c:v",
          "libx264",
          "-c:a",
          "aac",
          "-movflags",
          "frag_keyframe+empty_moov",
          "-f",
          "mp4",
          "pipe:1",
        ],
        { timeout: 60000 },
      ),
    );
    studio.generator.outputOverrides.set(3, footage("blue", 5, true));
    studio.generator.outputOverrides.set(4, footage("blue", 5, "silent"));
    await generateFilm(page);
    await button("Review cut").click({ timeout: 60000 });
    await button("Check audio").click();
    const review = page.getByRole("region", { name: "Audio review" });
    await expect(review).toContainText(
      /5.25–6.45 s.*Words match.*English.*Verify.*speaker/i,
    );
    await expect(review).toContainText(
      /6.70–7.90 s.*Words differ.*This is mine/i,
    );
    await expect(review).toContainText(
      /10.25–11.05 s.*French.*Possible language change.*English/i,
    );
    await expect(review).toContainText("Needs attention");
    await expect(review).toContainText(
      /6.70–7.90 s.*Possible speaker change.*130.*260/i,
    );
    const download = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download audio report" }).click();
    await page.getByLabel("Review shot").selectOption({ index: 1 });
    await page.getByLabel("Trim start (frames)").fill("12");
    await expect(
      page.getByText(/This trim may cut speech detected at 5.25–6.45 s/),
    ).toBeVisible();
    await page.getByLabel("Trim start (frames)").fill("0");
    await expect(page.getByText(/This trim may cut speech/)).toHaveCount(0);
    const file = info.outputPath("a.json");
    await (await download).saveAs(file);
    const report = JSON.parse(await readFile(file, "utf8"));
    expect(report.takeIds).toHaveLength(4);
    expect(report.score).toEqual({ verdict: "fail", evaluator: "audio@2" });
    expect(report.transcriber).toMatchObject({
      modelSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      cliSha256: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(JSON.stringify(report)).not.toContain("whisper-fixture.mjs");
    expect(report.findings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          shot: 2,
          start: 5.25,
          end: 6.45,
          timing: "pass",
          located: { start: 5.25, end: 6.45 },
          check: "line",
          verdict: "pass",
        }),
        expect.objectContaining({
          shot: 2,
          start: 5.25,
          end: 6.45,
          check: "speaker",
          verdict: "inconclusive",
        }),
        expect.objectContaining({
          shot: 2,
          start: 6.7,
          check: "speaker",
          verdict: "inconclusive",
          observed: expect.stringMatching(/Possible speaker change/),
        }),
        expect.objectContaining({
          shot: 3,
          check: "line",
          verdict: "fail",
          observed: expect.stringMatching(/Possible language change/),
        }),
        expect.objectContaining({ shot: 4, check: "silence", verdict: "pass" }),
        expect.objectContaining({
          shot: 2,
          start: 6.7,
          check: "line",
          verdict: "fail",
          kind: "problem",
          observed: expect.stringContaining("This is mine."),
        }),
      ]),
    );
  });
});

test("a reloaded plan rejects a prompt that drops the repeated line before rendering", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  studio.reply = propose;
  await page.getByLabel("Project workflow").selectOption("");
  await button("Plan from a brief").click();
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill("A courier repeats “Mine!” “Mine!” A voice replies “No.”");
  await button("Plan timed beats").click();
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await page.reload();
  await page.getByRole("button", { name: /2\. hands over/ }).click();
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill((await prompt.inputValue()).replace("Mine!", "Ours!"));
  await button("Check storyboard").click();
  await expect(page.getByText(/Shot 2.*prompt.*Mine!/i).first()).toBeVisible();
  await button("Render").click();
  await expect(button("Render final now")).toBeDisabled();
  expect(studio.generator.submissions).toEqual([]);
});

test("timed H3 keeps dungeon ambience and dialogue when effects are omitted", async ({
  page,
  studio,
}) => {
  const actions = [
    "Sven and Katya enter cautiously from off screen",
    "Katya turns to look at Sven",
    "Sven draws his sword",
  ];
  let ambience = "";
  let workflows: string[] | undefined;
  studio.reply = (request) => {
    if (request.stage === "outline")
      return {
        facts: "A dungeon",
        deliveries: ["Katya", "Sven"].map((speaker, i) => ({
          ...deliveries[i],
          speaker,
          shot: i + 2,
        })),
        beats: actions.map((action, i) => ({
          action,
          duration: i === 1 ? 10 : 5,
          profile: "h3-ref2va@1",
          state: [],
          ambience: i === 0 ? ambience : "",
          silence: false,
        })),
      };
    if (request.stage === "expand")
      workflows = request.profiles?.map((profile) => profile.id);
    const response = propose(request);
    for (const shot of response.shots ?? []) {
      if (typeof shot.prompt === "string") continue;
      shot.prompt.description = `Inside <Subject 1>, ${shot.action}.`;
      Reflect.deleteProperty(shot.prompt, "soundscape");
    }
    return response;
  };
  await page.getByLabel("Project workflow").selectOption("");
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill(`Shot 1: The shot opens with an empty dungeon. Sven and Katya enter cautiously from off screen.
Shot 2: Katya turns to look at Sven. Katya: "I don't like it Sven. Something is wrong about this place."
Shot 3: Sven draws his sword. Sven: "Prepare for trouble Katya."`);
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Shot 1: the planner omitted the H3 soundscape",
  );
  expect(workflows).toEqual(["h3-ref2va@1"]);
  ambience = "Water dripping";
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  const review = page.getByRole("region", { name: "Proposed changes" });
  await expect(review).toContainText(/Shot 2.*Katya.*I don't like it Sven/);
  await expect(review).toContainText(/Shot 3.*Sven.*Prepare for trouble Katya/);
  await review.getByRole("button", { name: /Shot 2 render prompt/ }).click();
  await expect(review.getByLabel("Proposed prompt")).toContainText(
    "overall_soundscape: Water dripping",
  );
});

test("repair speech leaking into effects before showing a proposal", async ({
  page,
  studio,
}) => {
  let leak = true;
  studio.reply = (request) => {
    const response = propose(request);
    const prompt = response.shots?.[1]?.prompt;
    if (prompt && typeof prompt !== "string")
      prompt.description = `[Speech] The courier pauses. [Speech] ${prompt.description}`;
    if (leak && prompt && typeof prompt !== "string") {
      prompt.soundscape = "Footsteps and <d>[English] Take it.</d>";
      leak = false;
    }
    return response;
  };
  await page.getByLabel("Project workflow").selectOption("");
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "The courier says “Take it.” “Please.” The watchmaker replies “Merci.”",
    );
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  const review = page.getByRole("region", { name: "Proposed changes" });
  await expect(review).toContainText(/Shot 2.*Courier.*Take it\./);
  await review.getByRole("button", { name: /Shot 2 render prompt/ }).click();
  const prompt = review.getByLabel("Proposed prompt");
  await expect(prompt).toContainText(
    /Take it\.<\/d> The courier pauses\. Courier .*Please\.<\/d> At <Subject 1>/,
  );
  await expect(prompt).not.toContainText("[Speech]");
  await expect(prompt).not.toContainText(/overall_soundscape:.*Take it/);
});

test("a locked performance survives replanning and blocks a conflicting line", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  studio.reply = propose;
  await page.getByLabel("Project workflow").selectOption("");
  await button("Plan from a brief").click();
  await page.getByText("Planning options", { exact: true }).click();
  const scenario = page.getByLabel("Scenario");
  await scenario.fill(
    "The courier says “Take it.” “Please.” The watchmaker replies “Merci.”",
  );
  await button("Plan timed beats").click();
  await button("Use this plan").click();
  await page.getByRole("button", { name: /2\. hands over/ }).click();
  await button("Lock shot").click();
  await button("Create").click();
  await button("Plan timed beats").click();
  await expect(
    page.getByRole("region", { name: "Proposed changes" }),
  ).toContainText(/Shot 2.*Courier.*Take it\./);
  await button("Discard proposal").click();
  await scenario.fill(
    "The courier says “Keep it.” “Please.” The watchmaker replies “Merci.”",
  );
  await button("Plan timed beats").click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /Shot 2.*locked.*Take it.*Unlock/i }),
  ).toBeVisible();
  expect(studio.generator.submissions).toEqual([]);
});

test("single quotes keep contractions and punctuation intact", async ({
  page,
  studio,
}) => {
  studio.reply = (request) => {
    const result = propose(request);
    for (const shot of result.shots ?? [])
      if (typeof shot.prompt !== "string") shot.prompt.music = "None";
    return result;
  };
  await page.getByLabel("Project workflow").selectOption("");
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "The courier says 'It's yours.' ‘I don’t want it: take it.’ The watchmaker whispers “No”",
    );
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  const review = page.getByRole("region", { name: "Proposed changes" });
  await expect(review).toContainText("It's yours.");
  await expect(review).toContainText("I don’t want it: take it.");
  await expect(review).toContainText("“No”");
});

test("warn about unplanned silence next to a speaking shot and repair an unassigned line", async ({
  page,
  studio,
}) => {
  studio.reply = (request) => {
    const result = propose(request);
    if (result.deliveries) {
      result.deliveries = result.deliveries.map((d) => ({
        ...d,
        shot: d.line === 1 ? 0 : d.shot,
      }));
      result.beats[0].silence = false;
    }
    return result;
  };
  await page.getByLabel("Project workflow").selectOption("");
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "The courier says “Take it.” “Please.” The watchmaker replies “Merci.”",
    );
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  const review = page.getByRole("region", { name: "Proposed changes" });
  await expect(review).toContainText(/Shot 2.*Courier.*Take it\./);
  await expect(review.getByRole("alert")).toContainText(
    /Shot 1.*silent.*ambience/,
  );
});

test("a line that fits the generated take but exceeds every visible interval stops planning", async ({
  page,
  studio,
}) => {
  studio.reply = propose;
  await page.getByLabel("Project workflow").selectOption("");
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "A courier says “I brought this package to your shop as soon as I possibly could.” “Here.” The watchmaker replies “Merci.”",
    );
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /Line 1.*I brought.*5\.45 s.*5 s.*visible/i }),
  ).toBeVisible();
  expect(studio.generator.submissions).toEqual([]);
});

test("timed cast keeps the returning voice separate from the cutaway", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  // Keep the workshop Setting separate from the unused portrait.
  await button("Manage images").click();
  await page
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/rider.jpg");
  await expect(button("rider.jpg")).toBeVisible();
  await button("Close images").click();
  await button("Cast").click();
  await button("Create film-only character").click();
  await page.getByRole("dialog").getByLabel("Name").fill("Courier");
  await page.getByLabel("Voice number").fill("7");
  await button("rider.jpg").click();
  await button("Add member").click();
  await button("Close Cast").click();
  await page.getByLabel("Project workflow").selectOption("");
  await button("Plan from a brief").click();
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "A courier tells a watchmaker “Yours,” then “Take it.” Cut away. The watchmaker replies off screen in French, “Merci !”",
    );
  let bad = true;
  studio.reply = (request) => {
    const result = propose(request);
    if (!result.beats) return result;
    const courier = request.cast?.[0];
    return {
      ...result,
      additions: [
        {
          id: "maker",
          name: "Watchmaker",
          appearance: "Blue eyes",
          costume: "Apron",
        },
      ],
      deliveries: deliveries.map((d) => ({
        ...d,
        memberId: d.line === 3 ? "maker" : courier?.id,
      })),
      beats: result.beats.map((b, i) => ({
        ...b,
        cast:
          i === 1
            ? [
                {
                  memberId: bad ? "foreign" : courier?.id,
                  portraitId: courier?.portraitIds[0],
                  textOnly: true,
                  action: "Gives box",
                },
                { memberId: "maker", action: "Receives box" },
              ]
            : [],
      })),
    };
  };
  await button("Plan timed beats").click();
  await expect(page.getByRole("alert")).toContainText("Unknown cast member");
  await expect(page.getByRole("alert")).toContainText(
    "Plan timed beats failed",
  );
  bad = false;
  await button("Plan timed beats").click();
  const changes = page.getByLabel("Shot changes");
  await expect(changes).toContainText("Courier (S7)");
  await expect(changes).toContainText("Receives box");
  await expect(changes).toContainText(
    "Portrait choice · rider.jpg · Text only",
  );
  await expect(changes).toContainText("Linked speaker · Watchmaker");
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.reload();
  await button("Storyboard").click();
  await page.getByRole("button", { name: /^2\. hands over/i }).click();
  await expect(
    page.getByLabel("Courier portrait").locator("option:checked"),
  ).toHaveText("rider.jpg");
  await expect(page.getByLabel("Courier text only")).toBeChecked();
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    /Courier \(S7\).*Yours,.*Courier \(S7\).*Take it\./,
  );
  await page.getByRole("button", { name: /^3\. leaves/i }).click();
  await expect(page.getByLabel("Show Watchmaker")).not.toBeChecked();
  await expect(
    page.getByLabel(/Off-screen speaker · Merci/).locator("option:checked"),
  ).toHaveText("Watchmaker");
});
