import type { savedPirate, savedStudy } from "./saved-footage.ts";
import {
  observe,
  matchAll,
  lampChange,
  reveal,
  type Fact,
  type Probe,
} from "./event-review.ts";
import { count, type Result } from "./control-counts.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { studyCut } from "./h3-scoring.ts";
import { planned } from "./h3-protocol.ts";
import { soundEvents } from "./event-sound.ts";

export async function audibilityControls(file: string, output: string) {
  const cut = studyCut({ ...planned[0], sound: "Audible track" });
  cut.board.shots[0].duration = 4;
  const muted = path.join(output, "muted.wav");
  await promisify(execFile)(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      "-n",
      "-i",
      file,
      "-t",
      "4",
      "-map",
      "0:a:0",
      "-af",
      "volume=0",
      muted,
    ],
    { timeout: 120000, windowsHide: true },
  );
  const controls = [];
  for (const [source, expected] of [
    [file, "pass"],
    [muted, "fail"],
  ] as const) {
    const audio = await soundEvents(cut, source, false);
    controls.push({
      category: "audibility",
      expected,
      actual: audio.critical,
      source: path.basename(source),
      evidence: audio.raw,
    });
  }
  return controls;
}

export function controlSummary(cases: Result[]) {
  const categories = [...new Set(cases.map((c) => c.category))];
  const counts = Object.fromEntries(
    categories.map((key) => [
      key,
      count(cases.filter((c) => c.category === key)),
    ]),
  );
  return {
    totals: count(cases),
    categories: counts,
    blocked: categories.filter((key) => {
      const group = counts[key];
      return (
        !group.hits ||
        !group.correctPasses ||
        group.falseAlarms ||
        group.missedCritical ||
        group.unresolved
      );
    }),
  };
}

// Frozen examples in docs/evaluator-controls.md. The model only sees the
// questions in observe(). Score the targeted event after all answers return.
export async function heldOutControls(
  study: Awaited<ReturnType<typeof savedStudy>>,
  pirates: Awaited<ReturnType<typeof savedPirate>>[],
  output: string,
) {
  const draft = (name: string) => {
    const clip = study.clips.find(
      (c) => c.shot.id === name && c.pass === "draft",
    );
    if (!clip) throw Error(`Missing control source ${name}`);
    return clip;
  };
  const [original, reused] = pirates;
  const close = draft("close"),
    prop = draft("prop");
  const evaluators: {
    source: string;
    model: string | undefined;
    digest: string | undefined;
    issue: string | undefined;
  }[] = [];
  async function examine(
    source: { file: string; sha256: string },
    probes: Probe[],
  ) {
    const { evidence, model, digest, issue } = await observe(
      source.file,
      probes,
    );
    evaluators.push({ source: source.sha256, model, digest, issue });
    return evidence;
  }
  const comparison = await examine(close, [
    { frame: 33, question: "appearance", reference: study.references[0] },
    { frame: 33, question: "appearance", reference: reused.reference },
  ]);
  const lamp = await examine(prop, [
    { question: "burner", frame: 9 },
    { question: "lamp", frame: 9 },
    { question: "lamp", frame: 201 },
    { question: "burner", frame: 201 },
  ]);
  const view = (frame: number): Probe[] => [
    { frame, question: "looking" },
    { frame, question: "ship" },
  ];
  const eye = await examine(original, view(345));
  const vessel = await examine(reused, [...view(345), ...view(441)]);
  const audio = await audibilityControls(reused.file, output);
  const cases: (Result & { evidence: unknown })[] = [];
  function pair(
    category: string,
    judge: (facts: Fact[]) => ReturnType<typeof matchAll>,
    positive: Fact[],
    negative: Fact[],
  ) {
    for (const [expected, evidence] of [
      ["pass", positive],
      ["fail", negative],
    ] as const) {
      const result = judge(evidence);
      cases.push({
        category,
        expected,
        actual: result.verdict,
        evidence: { ...result, samples: evidence },
      });
    }
  }
  pair("appearance", matchAll, [comparison[0]], [comparison[1]]);
  pair("lamp", lampChange, lamp, [...lamp].reverse());
  const looking = eye.map((s) => ({ ...s, source: original.sha256 }));
  const ship = vessel.map((s) => ({ ...s, source: reused.sha256 }));
  const ordered = [...looking, ...ship.slice(2)];
  pair("reveal", reveal, ordered, [...ship.slice(0, 2), ...ordered]);
  cases.push(...audio);
  return {
    version: "saved-controls@1",
    cases,
    evaluators,
    ...controlSummary(cases),
  };
}
