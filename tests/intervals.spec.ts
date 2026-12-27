import { test, expect } from "@playwright/test";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";
import { defaultExport, type Cut } from "../shared/film.ts";
import {
  cutProblems,
  matches,
  selectInterval,
  type IntervalScan,
} from "../shared/intervals.ts";

const transfer: IntervalScan = {
  frames: 243,
  fps: 24,
  actions: [
    { action: "takes the box", change: true },
    { action: "exits", change: true },
  ],
  points: [
    { frame: 0, phases: ["before", "before"] },
    { frame: 24, phases: ["before", "before"] },
    { frame: 48, phases: ["during", "before"] },
    { frame: 72, phases: ["after", "before"] },
    { frame: 96, phases: ["after", "during"] },
    { frame: 120, phases: ["after", "during"] },
    { frame: 132, phases: ["after", "after"] },
    { frame: 144, phases: ["after", "after"] },
    { frame: 242, phases: ["after", "after"] },
  ],
};
test("a five-second selection retains the whole handover before the exit", () => {
  const result = selectInterval(transfer, 120, 0);
  expect(result?.offset).toBeGreaterThanOrEqual(13);
  expect(result?.offset).toBeLessThanOrEqual(24);
  expect(result?.events.map((x) => [x.start, x.end])).toEqual([
    [24, 73],
    [72, 133],
  ]);
  expect(selectInterval(transfer, 120, 0, true)).toBeUndefined();
  expect(selectInterval(transfer, 120, 24, true)?.offset).toBe(24);
  expect(selectInterval(transfer, 96, 0)).toBeUndefined();
});

test("missing, reversed and premature events cannot pass even with the desired ending", () => {
  for (const scan of [
    { ...transfer, points: transfer.points.filter((p) => p.frame !== 48) },
    {
      ...transfer,
      points: transfer.points.map((p) => ({
        ...p,
        phases: p.phases.slice().reverse(),
      })),
    },
    {
      ...transfer,
      points: transfer.points.map((p) =>
        p.frame === 120
          ? { ...p, phases: ["before" as const, p.phases[1]] }
          : p,
      ),
    },
    ...(["seen", "unknown"] as const).map((disclosure) => ({
      ...transfer,
      conceal: "pocket watch",
      points: transfer.points.map((p) => ({
        ...p,
        disclosure: p.frame === 96 ? disclosure : ("clear" as const),
      })),
    })),
  ])
    expect(selectInterval(scan, 120, 0)).toBeUndefined();
});

test("a measured window is rechecked and cannot authorize a different take or timing", async () => {
  // The storyboard parser opens the studio database when imported. Never
  // point a test worker at an operator's library or another worker's lock.
  const previous = process.env.FILMMAKER_LIBRARY;
  process.env.FILMMAKER_LIBRARY = test.info().outputPath("library");
  const { checkTiming } = await import("../server/sound-plan.ts").finally(
    () => {
      if (previous === undefined) delete process.env.FILMMAKER_LIBRARY;
      else process.env.FILMMAKER_LIBRARY = previous;
    },
  );
  const planned = { start: 0.5, end: 4.5 };
  const shot = {
    ...blankShot(),
    id: "box",
    duration: 5,
    action: "Handover then exit",
    staging: { view: "person" as const, window: planned },
  };
  const board = { ...blankStoryboard(), shots: [shot] };
  const cut: Cut = {
    board,
    projectId: "shop",
    id: 1,
    status: "ready",
    settings: { ...defaultExport, fps: 24 },
    takeIds: ["source"],
    sourceOffsets: { box: 24 },
  };
  const check = () => checkTiming(board, 24, cut);
  expect(check).toThrow(/keep/);
  const events = selectInterval(transfer, 120, 24, true)?.events ?? [];
  cut.observedMotion = {
    box: { takeId: "source", action: shot.action, fps: 24, planned, events },
  };
  expect(check).not.toThrow();
  expect(shot.staging.window).toEqual({ start: 0.5, end: 4.5 });
  cut.takeIds = ["new"];
  expect(check).toThrow(/keep/);
  cut.takeIds = ["source"];
  cut.sourceOffsets = { box: 25 };
  expect(check).toThrow(/keep/);
  cut.sourceOffsets = { box: 24 };
  cut.trims = { box: { head: 0, tail: 12 } };
  expect(check).toThrow(/keep/);
});

test("bad joins, missing sound and contradicted identity block even an otherwise positive cut", () => {
  const shot = {
    verdict: "pass",
    frame: 0,
    observation: "Hands release the box.",
    status: "consistent",
  } as const;
  const picture = {
    score: { verdict: "pass" as const, evaluator: "fixture" },
    assessments: [{ shot }, { shot, join: shot }],
  };
  const cue = {
    shot: 1,
    check: "silence",
    kind: "pass",
    verdict: "pass",
    start: 0,
    end: 1,
    expected: "Quiet",
    observed: "Silent",
  } as const;
  const sound = [
    cue,
    { ...cue, shot: 2 },
    { ...cue, shot: 2, check: "join" as const },
  ];
  expect(cutProblems(2, picture, sound)).toEqual([]);
  expect(cutProblems(2, picture, sound.slice(0, 2))).toContain(
    "Shot 2 · unresolved join.",
  );
  const issue = {
    ...shot,
    status: "issue",
    verdict: "fail",
    observation: "Clasp changed shape.",
  } as const;
  expect(
    cutProblems(
      2,
      { ...picture, assessments: [{ shot }, { shot, join: issue }] },
      sound,
    ),
  ).toContain("Shot 2 · unresolved join.");
  expect(
    cutProblems(
      2,
      {
        ...picture,
        assessments: [
          { shot },
          {
            shot,
            join: shot,
            identities: [
              {
                ...issue,
                kind: "identity",
                attribute: "appearance",
                subject: "Box",
                shot: 2,
                expected: "Brass clasp",
                frames: [0],
                version: "test",
              },
            ],
          },
        ],
      },
      sound,
    ),
  ).toContain("Picture or continuity unresolved.");
  expect(
    cutProblems(2, picture, [
      ...sound,
      { ...cue, check: "speaker", kind: "uncertain", verdict: "inconclusive" },
    ]),
  ).toContain("Shot 1 · soundtrack unresolved.");
});

test("the assembled action must match the source in local frame coordinates", () => {
  const source = selectInterval(transfer, 120, 24, true);
  if (!source) throw Error("Missing witness");
  const shifted = (delta: number) => ({
    ...source,
    offset: 0,
    events: source.events.map((e) => ({
      ...e,
      start: e.start - 24 + delta,
      end: e.end - 24 + delta,
    })),
  });
  expect(matches(source, shifted(0), 24)).toBeTruthy();
  expect(matches(source, shifted(14), 24)).toBeFalsy();
  expect(selectInterval(transfer, 120, -1, true)).toBeUndefined();
});

test("a later reveal cannot appear before the first action and remain visible", () => {
  const scene: IntervalScan = {
    frames: 49,
    fps: 24,
    actions: [
      { action: "lift", change: true },
      { action: "watch", change: false },
    ],
    points: [
      { frame: 0, phases: ["before", "absent"] },
      { frame: 12, phases: ["during", "absent"] },
      { frame: 24, phases: ["after", "absent"] },
      { frame: 36, phases: ["after", "visible"] },
      { frame: 48, phases: ["after", "visible"] },
    ],
  };
  expect(selectInterval(scene, 49, 0)).toBeDefined();
  scene.points[0].phases[1] = "visible";
  expect(selectInterval(scene, 49, 0)).toBeUndefined();
});
