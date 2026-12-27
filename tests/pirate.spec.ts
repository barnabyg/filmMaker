import { expect } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { runQualification } from "./run-qualification.ts";
import { readFile, writeFile } from "node:fs/promises";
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
  plan,
  beats,
} from "./planning-fixture.ts";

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
  await mockDraft(generator);
  services.reply = (request) =>
    request.stage === "outline" ? {} : piratePlan(request);
  await pirateDraft(dir, env, true);
  expect(generator.submissions).toHaveLength(4);
  const report = JSON.parse(
    await readFile(info.outputPath("run", "draft.json"), "utf8"),
  );
  expect(report).toMatchObject({
    status: "awaiting review",
    videoRenders: 2,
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
  expect(score.shots).toHaveLength(2);
  expect(score.evaluationMs).toBeGreaterThan(0);
  await expect(pirateFinal(dir, env, report.sha256)).rejects.toThrow(
    /unresolved/,
  );
  await expect(pirateDraft(dir, env, true)).rejects.toThrow(
    /failed prompt writing/,
  );
  expect(generator.submissions).toHaveLength(4);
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
  for (const n of [3, 4]) generator.outputOverrides.set(n, small);
  await expect(
    pirateDraft(info.outputPath("run"), {
      backend: generator.url,
      planner,
      filmTimeoutMs: 45000,
    }),
  ).rejects.toThrow(/Shot 1.*512 × 288.*256 × 144/);
  expect(generator.submissions).toHaveLength(4);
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

test("pirate qualification flags a silent soundtrack before approval", async ({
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
  for (const n of [3, 4]) generator.outputOverrides.set(n, silent);
  await expect(
    pirateDraft(info.outputPath("run"), {
      backend: generator.url,
      planner,
      filmTimeoutMs: 45000,
    }),
  ).rejects.toThrow(/silent soundtrack/);
  expect(generator.submissions).toHaveLength(4);
});

const scored = test.extend<{
  observer: {
    port: number;
    model: string;
    early: boolean;
    incomplete?: boolean;
    wrongPeople?: boolean;
    cropped?: boolean;
    uncertain: boolean;
  };
}>({
  observer: async ({ browserName }, use) => {
    const observer = {
      port: 0,
      model: `fixture:${browserName}`,
      early: false,
      incomplete: false,
      wrongPeople: false,
      cropped: false,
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
        extension: 120,
        looking: 240,
        ship: observer.early ? 216 : 300,
        appearance: observer.wrongPeople ? 500 : 0,
        traits: 0,
        visibleFace: observer.cropped ? 999 : 0,
      };
      const answer =
        observer.uncertain && question === "ship"
          ? "unknown"
          : frame >= first[question]
            ? "yes"
            : "no";
      const evidence = {
        answer,
        observation:
          question === "ship" && frame === 300
            ? "Distant sail visible, hull indistinct."
            : `Recorded fixture for ${question}`,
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
  return plan(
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
}

scored(
  "pirate qualification requires explicit approval and independently catches a premature final reveal",
  async ({ services, observer }, info) => {
    test.setTimeout(900000);
    services.reply = scoredPlan;
    const { generator, planner } = services;
    generator.faults.freeVram = 8 * 1024 ** 3;
    generator.faults.unavailableQueue = true;
    const draft = await h3Clip(info.outputPath("d.mp4"), "512x288", "blue");
    for (const n of [3, 4]) generator.outputOverrides.set(n, draft);
    const dir = info.outputPath("run");
    const environment = {
      backend: generator.url,
      planner,
      vision: observer,
      filmTimeoutMs: 45000,
    };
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
    const promote = () => pirateFinal(dir, environment, run.sha256);
    await expect(pirateFinal(dir, environment)).rejects.toThrow(/approval/);
    await expect(
      pirateFinal(dir, environment, "different movie"),
    ).rejects.toThrow(/approval/);
    const file = info.outputPath("run", "draft-score.json");
    const original = await readFile(file);
    await writeFile(file, JSON.stringify({ ...review, cutId: 99 }));
    await expect(promote()).rejects.toThrow(/evidence/);
    await writeFile(file, original);
    expect(generator.submissions).toHaveLength(4);
    const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "red");
    for (const n of [5, 6]) generator.outputOverrides.set(n, final);
    observer.early = true;
    await expect(
      pirateFinal(
        dir,
        { backend: generator.url, filmTimeoutMs: 45000 },
        run.sha256,
      ),
    ).rejects.toThrow(/managed Qwen4/);
    expect(generator.submissions).toHaveLength(4);
    generator.faults.holdHistory = 6;
    try {
      await expect(
        pirateFinal(dir, { ...environment, filmTimeoutMs: 8000 }, run.sha256),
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
      status: "awaiting review",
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
      usableFilmMs: null,
      decision: "fail",
      interventions: 3,
    });
    await expect(promote()).rejects.toThrow(/already/);
    expect(generator.submissions).toHaveLength(6);
  },
);
scored(
  "a failed draft blocks approval and a selective retake keeps the other shot and first evidence",
  async ({ services, observer }, info) => {
    test.setTimeout(900000);
    services.reply = scoredPlan;
    const { generator, planner } = services;
    generator.faults.freeVram = 8 * 1024 ** 3;
    generator.faults.unavailableQueue = true;
    const env = {
      backend: generator.url,
      planner,
      vision: observer,
      filmTimeoutMs: 45000,
    };
    await mockDraft(generator);
    const dir = info.outputPath("run");
    const load = async (...files: string[]) =>
      JSON.parse(await readFile(info.outputPath("run", ...files), "utf8"));
    observer.early = true;
    await pirateDraft(dir, env);
    const first = await load("draft.json");
    const score = await load("draft-score.json");
    expect(score.failed).toEqual(["reveal", "plan"]);
    await expect(pirateFinal(dir, env, first.sha256)).rejects.toThrow(
      /Failed evidence/,
    );
    expect(generator.submissions).toHaveLength(4);
    generator.outputOverrides.set(
      5,
      await h3Clip(info.outputPath("repair.mp4"), "512x288", "green"),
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
      usableFilmMs: null,
      decision: "awaiting approval",
    });
    expect(cost.attempts.map((a: { outcome: string }) => a.outcome)).toEqual([
      "fail",
      "pass",
    ]);
    expect(cost.evaluationMs).toBeGreaterThan(0);
    expect(await load("draft-score.json")).toEqual(score);
    expect(await load("repair", "draft-score.json")).toMatchObject({
      verdict: "pass",
    });
    await expect(repairPirate(dir, env)).rejects.toThrow(/already/);
    expect(generator.submissions).toHaveLength(5);
  },
);
scored(
  "only an ambiguous event can receive a separate timecoded review before explicit approval",
  async ({ services, observer }, info) => {
    test.setTimeout(900000);
    services.reply = scoredPlan;
    const { generator, planner } = services;
    generator.faults.freeVram = 8 * 1024 ** 3;
    generator.faults.unavailableQueue = true;
    const env = {
      backend: generator.url,
      planner,
      vision: observer,
      filmTimeoutMs: 45000,
    };
    await mockDraft(generator);
    const dir = info.outputPath("run");
    const load = async (file: string) =>
      JSON.parse(await readFile(info.outputPath("run", file), "utf8"));
    observer.uncertain = true;
    await pirateDraft(dir, env);
    const first = await load("draft.json");
    const score = await load("draft-score.json");
    expect(score.unresolved).toEqual(["reveal"]);
    const review = await load("draft-exceptions.json");
    expect(Object.keys(review.events)).toEqual(["reveal"]);
    const approve = () => pirateFinal(dir, env, first.sha256);
    await expect(approve()).rejects.toThrow(/unresolved/);
    const file = info.outputPath("run", "draft-exceptions.json");
    review.reviewSeconds = 23;
    review.events.reveal = {
      seconds: 12.5,
      observation: "Hull and sail first appear after the look.",
      confirmed: true,
    };
    await writeFile(file, JSON.stringify({ ...review, sha256: "other" }));
    await expect(approve()).rejects.toThrow(/unresolved/);
    await writeFile(file, JSON.stringify(review));
    await expect(pirateFinal(dir, env)).rejects.toThrow(/approval/);
    expect(generator.submissions).toHaveLength(4);
    const final = await h3Clip(
      info.outputPath("final.mp4"),
      "1024x576",
      "blue",
    );
    for (const n of [5, 6]) generator.outputOverrides.set(n, final);
    observer.uncertain = false;
    generator.faults.holdHistory = 6;
    try {
      await expect(
        pirateFinal(dir, { ...env, filmTimeoutMs: 8000 }, first.sha256),
      ).rejects.toThrow(/timed out/);
    } finally {
      generator.release();
    }
    await approve();
    expect(await load("draft-score.json")).toEqual(score);
    expect(await load("approval.json")).toMatchObject({ exceptions: review });
    const cost = await load("study.json");
    expect(cost).toMatchObject({
      interventions: 3,
      decision: "pass",
      generatedPerDeliveredSecond: 2.025,
    });
    expect(
      cost.attempts.filter(
        (r: { exceptionSeconds?: number }) => r.exceptionSeconds === 23,
      ),
    ).toHaveLength(1);
    expect(cost.usableFilmMs).toBeGreaterThan(0);
  },
);
scored(
  "an incomplete answer after a valid reveal still blocks approval",
  async ({ services, observer }, info) => {
    test.setTimeout(900000);
    services.reply = scoredPlan;
    const { generator, planner } = services;
    generator.faults.freeVram = 8 * 1024 ** 3;
    generator.faults.unavailableQueue = true;
    const env = {
      backend: generator.url,
      planner,
      vision: observer,
      filmTimeoutMs: 45000,
    };
    await mockDraft(generator);
    const dir = info.outputPath("run");
    observer.incomplete = true;
    await pirateDraft(dir, env);
    const score = JSON.parse(
      await readFile(info.outputPath("run", "draft-score.json"), "utf8"),
    );
    expect(score.verdict).toBe("inconclusive");
    expect(score.unresolved).toContain("coverage");
    await expect(pirateFinal(dir, env, score.sha256)).rejects.toThrow(
      /unresolved/,
    );
    expect(generator.submissions).toHaveLength(4);
  },
);
scored(
  "multiple portrait mismatches cannot be repaired as a single failed shot",
  async ({ services, observer }, info) => {
    test.setTimeout(900000);
    services.reply = scoredPlan;
    const { generator, planner } = services;
    generator.faults.freeVram = 8 * 1024 ** 3;
    generator.faults.unavailableQueue = true;
    const env = {
      backend: generator.url,
      planner,
      vision: observer,
      filmTimeoutMs: 45000,
    };
    await mockDraft(generator);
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
  await mockDraft(generator);
  await expect(
    pirateDraft(info.outputPath("run"), {
      backend: generator.url,
      planner,
      filmTimeoutMs: 45000,
    }),
  ).rejects.toThrow(/EEXIST/);
  const report = JSON.parse(
    await readFile(info.outputPath("run", "study.json"), "utf8"),
  );
  expect(report.attempts[0].evaluationError).toContain("EEXIST");
  expect(report.evaluationMs).toBeGreaterThan(0);
  expect(report.decision).toBe("unscored");
  expect(await readFile(file, "utf8")).toBe("older result");
  expect(generator.submissions).toHaveLength(4);
});
scored(
  "cropped faces cannot support a portrait match even if the comparison claims a match",
  async ({ services, observer }, info) => {
    test.setTimeout(900000);
    services.reply = scoredPlan;
    const { generator, planner } = services;
    generator.faults.freeVram = 8 * 1024 ** 3;
    generator.faults.unavailableQueue = true;
    const env = {
      backend: generator.url,
      planner,
      vision: observer,
      filmTimeoutMs: 45000,
    };
    await mockDraft(generator);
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
