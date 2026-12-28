import { expect } from "@playwright/test";
import { writeFileSync } from "node:fs";
import {
  qualificationWorkspace,
  runQualification,
} from "./run-qualification.ts";
import { reportPirate } from "../qualification/pirate-report.ts";
import { assessTimeline, type Evidence } from "../qualification/temporal.ts";
import { cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { frameNumbers, h3Clip } from "./footage.ts";
import {
  pirateDraft,
  pirateFinal,
  repairPirate,
} from "../qualification/pirate.ts";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  test,
  mockDraft,
  piratePlan,
  pirateClips,
  plan,
  beats,
} from "./planning-fixture.ts";

test("a cancelled study remains distinct from a technical failure, even for a legacy attempt", async () => {
  const dir = test.info().outputPath("cancelled");
  await mkdir(dir);
  await writeFile(
    path.join(dir, "draft.json"),
    JSON.stringify({
      startedAt: 1000,
      elapsedMs: 100,
      interventions: 0,
      status: "failed",
      cut: { status: "cancelled" },
      takes: [],
      videoRenders: 0,
    }),
  );
  expect(await reportPirate(dir)).toMatchObject({
    decision: "cancelled",
    attempts: [{ outcome: "cancelled", technical: "cancelled" }],
    deliveredSeconds: 0,
  });
});

test("retry failed prompt writing with the original outline and stills only", async ({
  services,
}, info) => {
  test.setTimeout(12 * 60 * 1000);
  const dir = info.outputPath("run");
  const { generator, planner } = services;
  const env = { backend: generator.url, planner, filmTimeoutMs: 45000 };
  services.reply = (request) =>
    request.stage === "expand" ? { shots: [] } : piratePlan(request);
  await expect(pirateDraft(dir, env)).rejects.toThrow();
  expect(generator.submissions).toHaveLength(2);
  await pirateClips(generator);
  services.reply = (request) =>
    request.stage === "outline" ? {} : piratePlan(request);
  await pirateDraft(dir, env, true);
  expect(generator.submissions).toHaveLength(6);
  const report = JSON.parse(
    await readFile(info.outputPath("run", "draft.json"), "utf8"),
  );
  expect(report).toMatchObject({
    status: "awaiting review",
    videoRenders: 4,
    interventions: 1,
  });
  expect(
    JSON.parse(
      await readFile(info.outputPath("run", "draft-attempt-1.json"), "utf8"),
    ),
  ).toMatchObject({ status: "failed", videoRenders: 0 });
  const score = JSON.parse(
    await readFile(info.outputPath("run", "draft-score.json"), "utf8"),
  );
  expect(score).toMatchObject({
    pass: "draft",
    sha256: report.sha256,
    verdict: "inconclusive",
    events: {
      extension: { verdict: "inconclusive" },
      reveal: { verdict: "inconclusive" },
    },
    audio: { critical: "pass" },
  });
  expect(score.shots).toHaveLength(4);
  expect(score.evaluationMs).toBeGreaterThan(0);
  await expect(pirateFinal(dir, env)).rejects.toThrow(/approval/);
  await expect(pirateDraft(dir, env, true)).rejects.toThrow(
    /failed prompt writing/,
  );
  expect(generator.submissions).toHaveLength(6);
});

test("pirate qualification records reference failure without approving a final", async ({
  services,
}, info) => {
  services.reply = piratePlan;
  const { generator, planner } = services;
  generator.faults.rejectSetting = true;
  await expect(
    pirateDraft(info.outputPath("run"), {
      backend: generator.url,
      planner,
      filmTimeoutMs: 45000,
    }),
  ).rejects.toThrow(/Setting generation failed/);
  const report = JSON.parse(
    await readFile(info.outputPath("run", "draft.json"), "utf8"),
  );
  expect(report).toMatchObject({
    status: "failed",
    generatedSeconds: 0,
    deliveredSeconds: 0,
    interventions: 0,
    videoRenders: 0,
    cut: { status: "failed" },
  });
  expect(report.error).toContain("Setting generation failed");
  expect(generator.submissions).toHaveLength(1);
});

test("pirate qualification rejects scaled draft sources before approval", async ({
  services,
}, info) => {
  services.reply = piratePlan;
  const { generator, planner } = services;
  const small = await h3Clip(info.outputPath("wrong.mp4"), "256x144", "blue");
  for (const n of [3, 4, 5, 6]) generator.outputOverrides.set(n, small);
  await expect(
    pirateDraft(info.outputPath("run"), {
      backend: generator.url,
      planner,
      filmTimeoutMs: 45000,
    }),
  ).rejects.toThrow(/Shot 1.*512 × 288.*256 × 144/);
  expect(generator.submissions).toHaveLength(6);
});

test("pirate timeout retains the last accepted render and measured seconds", async ({
  services,
}, info) => {
  services.reply = piratePlan;
  const { generator, planner } = services;
  await mockDraft(generator);
  generator.faults.holdHistory = 4;
  try {
    await expect(
      pirateDraft(info.outputPath("run"), {
        backend: generator.url,
        planner,
        filmTimeoutMs: 8000,
      }),
    ).rejects.toThrow(/timed out/);
    const report = JSON.parse(
      await readFile(info.outputPath("run", "draft.json"), "utf8"),
    );
    expect(report).toMatchObject({
      status: "failed",
      videoRenders: 2,
      generatedSeconds: 10.125,
      costIncomplete: true,
      cut: { status: "rendering" },
    });
    expect(report.takes).toContainEqual(
      expect.objectContaining({
        submission: expect.objectContaining({ promptId: "4" }),
      }),
    );
  } finally {
    generator.release();
  }
});

test("a silent audio stream warns without blocking approval when review is skipped", async ({
  services,
}, info) => {
  services.reply = piratePlan;
  const { generator, planner } = services;
  const silent = await h3Clip(
    info.outputPath("s.mp4"),
    "512x288",
    "blue",
    true,
  );
  for (const n of [3, 4, 5, 6]) generator.outputOverrides.set(n, silent);
  const dir = info.outputPath("run");
  const env = {
    backend: generator.url,
    planner,
    filmTimeoutMs: 45000,
    review: "skip" as const,
  };
  await pirateDraft(dir, env);
  const load = async (file: string) =>
    JSON.parse(await readFile(path.join(dir, file), "utf8"));
  const draft = await load("draft.json");
  expect(draft.scenario).toBe(
    "A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.",
  );
  expect(draft.reviewStatus).toBe("skipped");
  expect(draft.warnings).toContainEqual(expect.stringMatching(/silent/));
  expect(draft.reopenedDuringJob).toBe(true);
  expect(await readdir(dir)).not.toContain("draft-score.json");
  await expect(pirateFinal(dir, env)).rejects.toThrow(/approval/);
  expect(generator.submissions).toHaveLength(6);
  const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "motion");
  for (const n of [7, 8, 9, 10]) generator.outputOverrides.set(n, final);
  await pirateFinal(
    dir,
    { ...env, review: { unavailable: "Missing local reviewer" } },
    draft,
  );
  expect(generator.submissions).toHaveLength(10);
  expect(await load("study.json")).toMatchObject({
    decision: "completed with warnings",
    warnings: expect.arrayContaining(["final · Requested review unavailable."]),
    interventions: 1,
    videoRenders: 8,
    deliveredSeconds: 20,
  });
  expect(await load("draft.json")).toEqual(draft);
  expect((await load("final.json")).reviewStatus).toBe("unavailable");
  expect((await load("final.json")).cut.approvedDraftId).toBe(draft.cut.id);
  await expect(pirateFinal(dir, env, draft)).rejects.toThrow(/already/);
});

test("an interrupted optional review preserves the verified draft and requires explicit approval", async ({
  services,
}, info) => {
  services.reply = piratePlan;
  const { generator, planner } = services;
  const env = {
    backend: generator.url,
    planner,
    review: "skip" as const,
    filmTimeoutMs: 45000,
  };
  const dir = info.outputPath("interrupted");
  await pirateClips(generator);
  await pirateDraft(dir, env);
  const file = path.join(dir, "draft.json");
  const draft = JSON.parse(await readFile(file, "utf8"));
  // Simulate stopping the process between saving the export and its score.
  await writeFile(file, JSON.stringify({ ...draft, reviewStatus: "pending" }));
  await expect(pirateFinal(dir, env)).rejects.toThrow(/approval/);
  expect(generator.submissions).toHaveLength(6);
  const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "motion");
  for (const n of [7, 8, 9, 10]) generator.outputOverrides.set(n, final);
  await pirateFinal(dir, env, draft);
  const report = JSON.parse(
    await readFile(path.join(dir, "study.json"), "utf8"),
  );
  expect(report.decision).toBe("completed with warnings");
  expect(report.warnings).toContain("draft · Review interrupted.");
  expect(generator.submissions).toHaveLength(10);
});

const scored = test.extend<{
  env: Parameters<typeof pirateDraft>[1];
  observer: {
    port: number;
    model: string;
    early: boolean;
    incomplete?: boolean;
    wrongPeople?: boolean;
    cropped?: boolean;
    conflict?: boolean;
    late?: boolean;
    wrongView?: boolean;
    isolated?: boolean;
    missingSight?: boolean;
    uncertain: boolean;
  };
}>({
  env: async ({ services, observer }, use) => {
    services.reply = scoredPlan;
    const { generator, planner } = services;
    generator.faults.freeVram = 8 * 1024 ** 3;
    generator.faults.unavailableQueue = true;
    await use({
      backend: generator.url,
      planner,
      vision: observer,
      filmTimeoutMs: 45000,
    });
  },
  observer: async ({ browserName }, use) => {
    const observer = {
      port: 0,
      model: `fixture:${browserName}`,
      early: false,
      incomplete: false,
      wrongPeople: false,
      cropped: false,
      conflict: false,
      late: false,
      wrongView: false,
      isolated: false,
      missingSight: false,
      uncertain: false,
    };
    const vision = createServer(async (req, res) => {
      if (req.url === "/api/show")
        return res.end('{"model_info":{},"capabilities":["vision"]}');
      if (req.url === "/api/tags")
        return res.end(
          JSON.stringify({
            models: [{ name: observer.model, digest: "test", size: 1024 }],
          }),
        );
      if (req.url === "/api/ps") return res.end('{"models":[]}');
      if (req.url === "/api/generate") return res.end('{"done":true}');
      let bytes = "";
      for await (const chunk of req) bytes += chunk;
      const data = JSON.parse(bytes);
      const { frame, currentFrames } = JSON.parse(data.messages.at(-1).content);
      if (currentFrames) {
        const check = {
          frame: currentFrames[0],
          status:
            observer.early && currentFrames[0] === 0 ? "issue" : "consistent",
          observation: "Recorded movement matches the planned action.",
        };
        return res.end(
          JSON.stringify({
            done: true,
            message: { content: JSON.stringify({ shot: check, join: check }) },
          }),
        );
      }
      const question: string = data.format.required[0];
      if (observer.incomplete && frame === 468 && question === "looking")
        return res.end('{"done":true,"done_reason":"length"}');
      const first: Record<string, number> = {
        wheel: 0,
        sail: 48,
        sighting: observer.missingSight ? 108 : 48,
        sections: 0,
        slide: 120,
        rigid: observer.conflict ? 0 : 500,
        hands: 0,
        sleeves: 0,
        prop: 0,
        looking: observer.late ? 84 : 240,
        ship: observer.early ? 216 : 300,
        appearance: observer.wrongPeople ? 500 : 0,
        traits: 0,
        visibleFace:
          observer.cropped ||
          (observer.wrongView && frame >= 120 && frame < 240)
            ? 999
            : 0,
      };
      const answer =
        observer.uncertain && question === "ship"
          ? "unknown"
          : (
                observer.isolated && question === "ship"
                  ? frame === 312
                  : frame >= first[question]
              )
            ? "yes"
            : "no";
      const observations: Record<string, [string, string]> = {
        visibleFace: [
          "Only hands and torso in view.",
          "Face visible with both eyes and nose.",
        ],
        looking: [
          "No telescope at the eye.",
          "Telescope eyepiece held against his eye.",
        ],
        ship: [
          "No other boat visible.",
          "Separate ship with hull and sail on the horizon.",
        ],
        wheel: ["No wheel visible.", "Captain at a wooden wheel."],
        sail: ["No distant sail.", "A triangular sail on open water."],
        sighting: [
          "Sail behind the captain.",
          "Sail directly along the captain's gaze.",
        ],
        sections: ["No tool.", "Brass telescope with two visible rings."],
        rigid: [
          "Joints move relative to the barrel.",
          "Rigid sections stay fixed.",
        ],
        hands: ["No hands in view.", "Both hands hold a brass tool."],
        sleeves: ["Different clothes.", "Dark sleeves match."],
        prop: ["Different grip.", "Brass telescope matches."],
        traits: ["Faces differ.", "Same beard and facial features."],
        appearance: ["Different coat.", "Dark coat and headwear match."],
      };
      const evidence = {
        answer,
        observation:
          question === "ship" && frame === 300
            ? "Distant sail visible, hull indistinct."
            : question === "slide" && answer === "yes"
              ? "Inner tube slides apart from brass ring."
              : (observations[question]?.[answer === "yes" ? 1 : 0] ??
                "Joints remain fixed."),
      };
      res.end(
        JSON.stringify({
          done: true,
          message: { content: JSON.stringify({ [question]: evidence }) },
        }),
      );
    });
    vision.listen(0, "127.0.0.1");
    await once(vision, "listening");
    try {
      const address = vision.address();
      if (!address || typeof address === "string") throw Error("No service");
      observer.port = address.port;
      await use(observer);
    } finally {
      vision.close();
    }
  },
});
function scoredPlan(request: Parameters<typeof plan>[0]) {
  const pictures = [
    { subject: "Captain", role: "Character", details: "Pirate in blue" },
    { subject: "Sea", role: "Setting", details: "Blue sea" },
  ];
  const reply = plan(
    request,
    beats.map((b, i) => ({
      ...b,
      scene: "Wheel",
      pictures,
      action: i
        ? "sees another ship"
        : "spots a sail and extends a brass telescope",
    })),
  );
  if (reply.moments) for (const moment of reply.moments) moment.view = "person";
  return reply;
}
async function movingDraft(
  generator: Parameters<typeof mockDraft>[0],
  count = 2,
) {
  const clip = await h3Clip(
    test.info().outputPath("motion.mp4"),
    "512x288",
    "motion",
  );
  for (let i = 0; i < count; i++) generator.outputOverrides.set(3 + i, clip);
}

scored(
  "temporal controls and replays stay separate from qualification and the saved cuts",
  async ({ services, env, observer }, info) => {
    test.setTimeout(1200000);
    const { generator } = services;
    services.reply = piratePlan;
    await movingDraft(generator, 4);
    const ids = ["1798318597505", "1798320946795", "1798377561932"];
    const root = await qualificationWorkspace(info);
    const parent = path.join(root, "projects", "pirate");
    await mkdir(parent, { recursive: true });
    const first = path.join(parent, ids[0]);
    await pirateDraft(first, env);
    const original = await readFile(
      path.join(first, "draft-score.json"),
      "utf8",
    );
    for (const id of ids.slice(1))
      await cp(first, path.join(parent, id), { recursive: true });
    const output = info.outputPath("results");
    await runQualification(
      [path.resolve("qualification/temporal-controls.ts")],
      900000,
      {
        COMFYUI_URL: generator.url,
        FILMMAKER_QUALIFICATION_DIR: output,
        FILMMAKER_VISION_MODEL: observer.model,
        FILMMAKER_VISION_PORT: String(observer.port),
      },
      root,
    );
    const [folder] = await readdir(output);
    const report = path.join(output, folder);
    generator.faults.totalVram = 24 * 1024 ** 3;
    const motionOutput = info.outputPath("motion-study");
    await runQualification(
      [path.resolve("qualification/motion-replay.ts")],
      900000,
      {
        COMFYUI_URL: generator.url,
        FILMMAKER_QUALIFICATION_DIR: motionOutput,
        FILMMAKER_VISION_MODEL: observer.model,
        FILMMAKER_VISION_PORT: String(observer.port),
      },
      root,
    );
    const [motionFolder] = await readdir(motionOutput);
    const motion = JSON.parse(
      await readFile(
        path.join(motionOutput, motionFolder, "motion.json"),
        "utf8",
      ),
    );
    expect(motion).toMatchObject({
      version: "relative-motion@1",
      qualified: false,
      controlsPassed: false,
      results: [
        { group: "development", totals: { cases: 12 } },
        { group: "holdout", totals: { cases: 12 } },
      ],
    });
    expect(motion.reports).toHaveLength(3);
    for (const replay of motion.reports) {
      // The fixture claims extension on generic moving footage.
      expect(replay.events.extension.verdict).toBe("inconclusive");
    }
    expect(
      JSON.parse(await readFile(path.join(report, "controls.json"), "utf8")),
    ).toMatchObject({
      version: "pirate@4",
      development: { totals: { cases: 12 } },
      independentHoldouts: 0,
      qualified: false,
    });
    for (const id of ids) {
      expect(
        await readFile(path.join(parent, id, "draft-score.json"), "utf8"),
      ).toBe(original);
      expect(
        JSON.parse(
          await readFile(path.join(report, id, "draft-score.json"), "utf8"),
        ),
      ).toMatchObject({
        version: "pirate@4",
        complete: true,
      });
    }
    expect(generator.submissions).toHaveLength(6);
  },
);
scored(
  "an insert can omit the face, but motion needs its own interval before use",
  async ({ services, env, observer }, info) => {
    test.setTimeout(900000);
    const { generator } = services;
    services.reply = piratePlan;
    await movingDraft(generator, 4);
    observer.wrongView = true;
    const dir = info.outputPath("run");
    await pirateDraft(dir, env);
    const read = async (folder: string) =>
      JSON.parse(
        await readFile(info.outputPath(folder, "draft-score.json"), "utf8"),
      );
    const score = await read("run");
    expect(score).toMatchObject({
      verdict: "pass",
      events: {
        appearance: { verdict: "pass" },
        extension: { frame: 156 },
        contact: { frame: 240 },
      },
    });
    expect(score.shots.map((s: { view: string }) => s.view)).toEqual([
      "person",
      "detail",
      "person",
      "scene",
    ]);
    expect(score.evidence).toContainEqual(
      expect.objectContaining({ question: "prop", comparedTo: 180 }),
    );
    expect(score.evidence).toContainEqual(
      expect.objectContaining({
        frame: 168,
        question: "ship",
        region: "right",
      }),
    );
    expect(
      score.evidence.some(
        (f: { question: string; frame: number }) =>
          f.frame >= 120 && f.frame < 240 && f.question === "traits",
      ),
    ).toBe(false);
    observer.late = true;
    await runQualification(
      [
        "qualification/score-pirate.ts",
        dir,
        "draft",
        info.outputPath("wrong-order"),
      ],
      180000,
      {
        FILMMAKER_LIBRARY: info.outputPath("offline"),
        COMFYUI_URL: generator.url,
        FILMMAKER_VISION_MODEL: observer.model,
        FILMMAKER_VISION_PORT: String(observer.port),
      },
    );
    expect((await read("wrong-order")).events.extension.verdict).toBe("fail");
    expect(generator.submissions).toHaveLength(6);

    // Reuse the passing export's observations with unsupported answers.
    // Motion in the use shot cannot replace missing motion in the insert.
    const evidence: Evidence[] = score.evidence;
    for (const e of evidence) {
      if (e.question === "rigid" && e.frame < 240)
        e.observation = "The joint spacing remains fixed.";
      if (e.question === "visibleFace")
        e.observation = "Only hands holding a telescope.";
      if (e.question === "ship" && e.value)
        e.observation = "A sail only, no hull is visible.";
      if (e.question === "sighting" && e.value)
        e.observation = "Sail behind the captain.";
    }
    const disputed = assessTimeline(score.shots, evidence);
    for (const event of [
      "appearance",
      "traits",
      "extension",
      "clue",
      "reveal",
    ] as const)
      expect(disputed.events[event].verdict).toBe("inconclusive");
    expect(disputed.failedFrames).toEqual([]);
    expect(disputed.earlyFrames).toEqual([]);
  },
);
scored(
  "a single unconfirmed reveal and sighting during the change remain unresolved",
  async ({ services, env, observer }, info) => {
    test.setTimeout(900000);
    await movingDraft(services.generator);
    observer.isolated = true;
    observer.missingSight = true;
    await pirateDraft(info.outputPath("run"), env);
    const score = JSON.parse(
      await readFile(info.outputPath("run", "draft-score.json"), "utf8"),
    );
    expect(score.unresolved).toEqual(["clue", "reveal"]);
    await expect(repairPirate(info.outputPath("run"), env)).rejects.toThrow(
      /proven failure/,
    );
    expect(services.generator.submissions).toHaveLength(4);
  },
);
scored(
  "pirate qualification requires explicit approval and independently catches a premature final reveal",
  async ({ services, observer, env: environment }, info) => {
    test.setTimeout(900000);
    const { generator } = services;
    const draft = await h3Clip(info.outputPath("d.mp4"), "512x288", "motion");
    for (const n of [3, 4]) generator.outputOverrides.set(n, draft);
    const dir = info.outputPath("run");
    await pirateDraft(dir, environment);
    expect(generator.submissions).toHaveLength(4);
    const load = async (file: string) =>
      JSON.parse(await readFile(info.outputPath("run", file), "utf8"));
    const run = await load("draft.json");
    expect(run).toMatchObject({
      status: "awaiting review",
      generatedSeconds: 20.25,
      deliveredSeconds: 20,
      interventions: 0,

      media: {
        width: 512,
        height: 288,
        frames: 480,
        fps: 24,
        streams: ["video", "audio"],
      },
    });
    expect(frameNumbers(info.outputPath("run", "draft.mp4"))).toHaveLength(480);
    const review = await load("draft-score.json");
    expect(review).toMatchObject({
      plan: {
        score: { verdict: "pass" },
        assessments: [
          { shot: { frame: 0 } },
          { shot: { frame: 240 }, join: { frame: 240 } },
        ],
      },
      verdict: "pass",
      cutId: run.cut.id,
      sha256: run.sha256,
      events: {
        traits: { verdict: "pass" },
        extension: { seconds: 5 },
        reveal: { seconds: 13 },
      },
    });
    const promote = () => pirateFinal(dir, environment, run);
    await expect(pirateFinal(dir, environment)).rejects.toThrow(/approval/);
    await expect(
      pirateFinal(dir, environment, { ...run, sha256: "different movie" }),
    ).rejects.toThrow(/approval/);
    const file = info.outputPath("run", "draft-score.json");
    const original = await readFile(file);
    await writeFile(file, JSON.stringify({ ...review, cutId: 99 }));
    await expect(promote()).rejects.toThrow(/evidence/);
    await writeFile(file, original);
    const record = path.join(dir, "draft.json");
    const changed = structuredClone(run);
    changed.submissions[0].graph["124"].inputs.steps++;
    await writeFile(record, JSON.stringify(changed));
    await expect(promote()).rejects.toThrow(/submitted H3 graph/);
    await writeFile(record, JSON.stringify(run));
    expect(generator.submissions).toHaveLength(4);
    const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "motion");
    for (const n of [5, 6]) generator.outputOverrides.set(n, final);
    observer.early = true;
    await expect(
      pirateFinal(dir, { backend: generator.url, filmTimeoutMs: 45000 }, run),
    ).rejects.toThrow(/managed Qwen4/);
    expect(generator.submissions).toHaveLength(4);
    generator.faults.holdHistory = 6;
    try {
      await expect(
        pirateFinal(dir, { ...environment, filmTimeoutMs: 8000 }, run),
      ).rejects.toThrow(/timed out/);
      expect(await load("final.json")).toMatchObject({
        status: "failed",
        videoRenders: 2,
        generatedSeconds: 10.125,
        costIncomplete: true,
      });
    } finally {
      generator.release();
    }
    await promote();
    const finished = await load("final.json");
    expect(finished).toMatchObject({
      status: "delivered",
      interventions: 1,
      generatedSeconds: 20.25,
      deliveredSeconds: 20,
      cut: { approvedDraftId: run.cut.id },
      media: { width: 1024, height: 576, frames: 480 },
    });
    expect(frameNumbers(info.outputPath("run", "final.mp4"))).toHaveLength(480);
    for (const entry of finished.submissions) {
      const approved = run.submissions.find(
        (s: { id: string }) => s.id === entry.draftTakeId,
      );
      expect(entry.seed).toBe(approved.seed);
      expect(entry.referenceHashes).toEqual(approved.referenceHashes);
      expect(entry.referenceHashes).toHaveLength(2);
    }
    expect(await load("final-score.json")).toMatchObject({
      verdict: "fail",
      failed: ["reveal", "plan"],
      sha256: finished.sha256,
      events: { reveal: { seconds: 9 } },
    });
    expect(await load("study.json")).toMatchObject({
      generatedSeconds: 40.5,
      videoRenders: 4,
      deliveredSeconds: 20,
      decision: "completed with warnings",
      warnings: expect.arrayContaining(["final · reveal"]),
      interventions: 3,
      approvals: 1,
      retries: 2,
    });
    await expect(promote()).rejects.toThrow(/already/);
    expect(generator.submissions).toHaveLength(6);
  },
);
scored(
  "an optional manual repair keeps the first result and cannot approve the changed selection",
  async ({ services, observer, env }, info) => {
    test.setTimeout(900000);
    const { generator } = services;
    await movingDraft(generator);
    const dir = info.outputPath("run");
    const load = async (...files: string[]) =>
      JSON.parse(await readFile(info.outputPath("run", ...files), "utf8"));
    observer.early = true;
    observer.conflict = true;
    await pirateDraft(dir, env);
    const first = await load("draft.json");
    const score = await load("draft-score.json");
    expect(score.failed).toEqual(["reveal", "plan"]);
    expect(score.unresolved).toEqual(["extension"]);
    await expect(pirateFinal(dir, env)).rejects.toThrow(/approval/);
    expect(generator.submissions).toHaveLength(4);
    generator.outputOverrides.set(
      5,
      await h3Clip(info.outputPath("repair.mp4"), "512x288", "motion"),
    );
    observer.early = false;
    await repairPirate(dir, env);
    expect(generator.submissions).toHaveLength(5);
    const repair = await load("repair", "draft.json");
    expect(repair.cut.takeIds[0]).not.toBe(first.cut.takeIds[0]);
    expect(repair.cut.takeIds[1]).toBe(first.cut.takeIds[1]);
    expect(repair.videoRenders).toBe(1);
    expect(repair.generatedSeconds).toBe(10.125);
    const cost = await load("repair", "study.json");
    expect(cost).toMatchObject({
      generatedSeconds: 30.375,
      videoRenders: 3,
      interventions: 1,
      deliveredSeconds: 0,
      deliveryMs: null,
      decision: "awaiting approval",
    });
    expect(cost.attempts.map((a: { outcome: string }) => a.outcome)).toEqual([
      "fail",
      "inconclusive",
    ]);
    expect(cost.evaluationMs).toBeGreaterThan(0);
    expect(await load("draft-score.json")).toEqual(score);
    expect(await load("repair", "draft-score.json")).toMatchObject({
      verdict: "inconclusive",
      unresolved: ["extension"],
      events: { reveal: { verdict: "pass" } },
    });
    const child = info.outputPath("run", "repair");
    await expect(pirateFinal(child, env, first)).rejects.toThrow(/approval/);
    await expect(repairPirate(child, env)).rejects.toThrow(/already/);
    await expect(repairPirate(dir, env)).rejects.toThrow(/already/);
    expect(generator.submissions).toHaveLength(5);
  },
);
scored(
  "explicit approval keeps known draft failures through a resumed final without score sheets",
  async ({ services, observer, env }, info) => {
    test.setTimeout(900000);
    const { generator } = services;
    await movingDraft(generator);
    const dir = info.outputPath("run");
    const load = async (file: string) =>
      JSON.parse(await readFile(info.outputPath("run", file), "utf8"));
    observer.early = true;
    await pirateDraft(dir, env);
    const first = await load("draft.json");
    const score = await load("draft-score.json");
    expect(score.failed).toContain("reveal");
    expect(await readdir(dir)).not.toContain("draft-exceptions.json");
    const approve = () => pirateFinal(dir, env, first);
    await expect(pirateFinal(dir, env)).rejects.toThrow(/approval/);
    expect(generator.submissions).toHaveLength(4);
    const final = await h3Clip(
      info.outputPath("final.mp4"),
      "1024x576",
      "motion",
    );
    for (const n of [5, 6]) generator.outputOverrides.set(n, final);
    observer.early = false;
    generator.faults.holdHistory = 6;
    try {
      await expect(
        pirateFinal(dir, { ...env, filmTimeoutMs: 8000 }, first),
      ).rejects.toThrow(/timed out/);
    } finally {
      generator.release();
    }
    await approve();
    expect(await load("draft-score.json")).toEqual(score);
    expect((await load("approval.json")).warnings).toContain("reveal");
    const cost = await load("study.json");
    expect(cost).toMatchObject({
      interventions: 2,
      approvals: 1,
      retries: 1,
      decision: "completed with warnings",
      warnings: expect.arrayContaining(["draft · reveal"]),
      generatedPerDeliveredSecond: 2.025,
    });
    expect(cost.deliveryMs).toBeGreaterThan(0);
    expect(cost.wallClockMs).toBeGreaterThanOrEqual(cost.deliveryMs);
  },
);
scored(
  "incomplete coverage remains advisory after approval",
  async ({ services, observer, env }, info) => {
    test.setTimeout(900000);
    const { generator } = services;
    await movingDraft(generator);
    const dir = info.outputPath("run");
    observer.incomplete = true;
    await pirateDraft(dir, env);
    const score = JSON.parse(
      await readFile(info.outputPath("run", "draft-score.json"), "utf8"),
    );
    expect(score.verdict).toBe("inconclusive");
    expect(score.unresolved).toContain("coverage");
    expect(generator.submissions).toHaveLength(4);
    observer.incomplete = false;
    const final = await h3Clip(
      info.outputPath("final.mp4"),
      "1024x576",
      "motion",
    );
    for (const n of [5, 6]) generator.outputOverrides.set(n, final);
    await pirateFinal(
      dir,
      env,
      JSON.parse(await readFile(path.join(dir, "draft.json"), "utf8")),
    );
    const report = JSON.parse(
      await readFile(path.join(dir, "study.json"), "utf8"),
    );
    expect(report.warnings).toContain("draft · coverage");
    expect(generator.submissions).toHaveLength(6);
  },
);
scored(
  "multiple portrait mismatches cannot be repaired as a single failed shot",
  async ({ services, observer, env }, info) => {
    test.setTimeout(900000);
    const { generator } = services;
    await movingDraft(generator);
    const dir = info.outputPath("run");
    observer.wrongPeople = true;
    await pirateDraft(dir, env);
    await expect(repairPirate(dir, env)).rejects.toThrow(/one affected shot/);
    expect(generator.submissions).toHaveLength(4);
  },
);
test("failed scoring preserves the error and evaluation cost without overwriting earlier evidence", async ({
  services,
}, info) => {
  test.setTimeout(900000);
  const { generator, planner } = services;
  const file = info.outputPath("run", "draft-score.json");
  services.reply = (request) => {
    if (request.stage === "outline") writeFileSync(file, "older result");
    return piratePlan(request);
  };
  await pirateClips(generator);
  await pirateDraft(info.outputPath("run"), {
    backend: generator.url,
    planner,
    filmTimeoutMs: 45000,
  });
  const report = JSON.parse(
    await readFile(info.outputPath("run", "study.json"), "utf8"),
  );
  expect(report.attempts[0].evaluationError).toContain("EEXIST");
  expect(report.evaluationMs).toBeGreaterThan(0);
  expect(report.decision).toBe("awaiting approval");
  expect(report.warnings).toContain("draft · Requested review unavailable.");
  expect(await readFile(file, "utf8")).toBe("older result");
  expect(generator.submissions).toHaveLength(6);
});
scored(
  "cropped faces cannot support a portrait match even if the comparison claims a match",
  async ({ services, observer, env }, info) => {
    test.setTimeout(900000);
    const { generator } = services;
    await movingDraft(generator);
    const dir = info.outputPath("run");
    observer.cropped = true;
    await pirateDraft(dir, env);
    const score = JSON.parse(
      await readFile(info.outputPath("run", "draft-score.json"), "utf8"),
    );
    const replay = info.outputPath("evaluation");
    observer.cropped = false;
    await runQualification(
      ["qualification/score-pirate.ts", dir, "draft", replay],
      90000,
      {
        FILMMAKER_LIBRARY: info.outputPath("offline"),
        COMFYUI_URL: generator.url,
        FILMMAKER_VISION_MODEL: observer.model,
        FILMMAKER_VISION_PORT: String(observer.port),
      },
    );
    const reassessed = JSON.parse(
      await readFile(info.outputPath("evaluation", "draft-score.json"), "utf8"),
    );
    expect(reassessed.verdict).toBe("pass");
    expect(
      JSON.parse(
        await readFile(info.outputPath("run", "draft-score.json"), "utf8"),
      ),
    ).toEqual(score);
    expect(score.events.traits.verdict).toBe("inconclusive");
    expect(score.events.appearance.verdict).toBe("inconclusive");
    expect(score.verdict).toBe("inconclusive");
    expect(generator.submissions).toHaveLength(4);
  },
);
