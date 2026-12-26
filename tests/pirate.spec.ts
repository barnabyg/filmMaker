import { expect } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { frameNumbers, h3Clip } from "./footage.ts";
import { pirateDraft, pirateFinal } from "../qualification/pirate.ts";
import { test, mockDraft, piratePlan } from "./planning-fixture.ts";

test("retry failed prompt writing with the original outline and stills only", async ({
  services,
}, info) => {
  test.setTimeout(240000);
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

test("pirate qualification stops with local evidence for human review", async ({
  services,
}, info) => {
  test.setTimeout(300000);
  services.reply = piratePlan;
  const { generator, planner } = services;
  const draft = await h3Clip(info.outputPath("d.mp4"), "512x288", "blue");
  for (const n of [3, 4]) generator.outputOverrides.set(n, draft);
  const dir = info.outputPath("run");
  const environment = { backend: generator.url, planner, filmTimeoutMs: 45000 };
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
    peakVramBytes: 6144,
    media: {
      width: 512,
      height: 288,
      frames: 480,
      fps: 24,
      streams: ["video", "audio"],
    },
  });
  expect(frameNumbers(info.outputPath("run", "draft.mp4"))).toHaveLength(480);
  const review = await load("draft-review.json");
  expect(review).toMatchObject({
    approveFinal: false,
    cutId: run.cut.id,
    sha256: run.sha256,
  });
  const promote = () => pirateFinal(dir, environment);
  await expect(promote()).rejects.toThrow(/approval/);
  const saveReview = (sha256: string) =>
    writeFile(
      info.outputPath("run", "draft-review.json"),
      JSON.stringify({
        ...review,
        sha256,
        approveFinal: true,
        watchedWithSound: true,
        recognisableCaptain: "pass",
        spotsSailAtWheel: "pass",
        extendsBeforeLooking: "pass",
        secondShipReveal: "pass",
        sound: "pass",
        observations: "Fixture approval at 12 s",
        reviewSeconds: 24,
      }),
    );
  await saveReview("different movie");
  await expect(promote()).rejects.toThrow(/approval/);
  expect(generator.submissions).toHaveLength(4);
  const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "red");
  for (const n of [5, 6]) generator.outputOverrides.set(n, final);
  await saveReview(run.sha256);
  await expect(
    pirateFinal(dir, { backend: generator.url, filmTimeoutMs: 45000 }),
  ).rejects.toThrow(/managed Qwen4/);
  expect(generator.submissions).toHaveLength(4);
  generator.faults.holdHistory = 6;
  try {
    await expect(
      pirateFinal(dir, { ...environment, filmTimeoutMs: 8000 }),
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
    expect(entry.referenceHashes).toHaveLength(1);
  }
  await expect(promote()).rejects.toThrow(/already/);
  expect(generator.submissions).toHaveLength(6);
});
