import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { WorkflowGraph } from "../server/generator.ts";
import type { Attempt } from "./h3-protocol.ts";
import { verifyStudy } from "./h3-inputs.ts";
import { scoreStudy } from "./h3-scoring.ts";
import type { Verdict as Score } from "../shared/review-score.ts";

const dir = process.argv[2];
const automated = process.argv[3] === "--auto";
if (process.argv.length > (automated ? 4 : 3))
  throw Error("Usage: report:h3-pairs -- directory [--auto]");
if (!dir)
  throw Error("Provide the directory containing run.json and review.json.");
const load = async (name: string) =>
  JSON.parse(await readFile(path.join(dir, name), "utf8"));
interface Shot {
  id: string;
  seed: number;
  prompt: string;
}
const {
  profile,
  template,
  environment,
  backend,
  shots,
  passes,
  attempts,
}: {
  profile: string;
  template: WorkflowGraph;
  environment: unknown;
  backend: string;
  shots: Shot[];
  passes: unknown;
  attempts: Attempt[];
} = await load("run.json");
const criteria = [
  "identity",
  "framing",
  "motion",
  "direction",
  "timing",
  "sound",
  "usability",
];
interface Clip {
  file: string;
  shot: string;
  scores: Record<string, Score>;
  reviewSeconds: number;
  observations: string;
}
const {
  clips: original,
  retries,
  exceptionSeconds: draftExceptionSeconds = 0,
  exceptionReviews = [],
}: {
  clips: Clip[];
  exceptionSeconds?: number;
  exceptionReviews?: { shot: string; pass: string; seconds: number }[];
  retries: {
    shot: string;
    pass: string;
    renderSeconds: number;
    reviewSeconds: number;
  }[];
} = await load("review.json");

if (
  shots.length !== 5 ||
  attempts.length !== 10 ||
  (!automated && original.length !== attempts.filter((a) => !a.failure).length)
)
  throw Error(
    "Incomplete study. Expected five pairs and one review per playable clip.",
  );
const seconds = (n: number) => Number.isFinite(n) && n > 0;
let clips = original;
function result(shot: string, pass: string) {
  const attempt = attempts.find((a) => a.shot === shot && a.pass === pass);
  if (!attempt) throw Error(`Missing ${shot} ${pass}.`);
  const { file, elapsedMs, peakVramBytes, failure } = attempt;
  const renderSeconds = elapsedMs / 1000;
  if (failure)
    return {
      outcome: "inconclusive",
      scores: undefined,
      renderSeconds,
      reviewSeconds: 0,
      peakVramBytes,
      failure,
    };
  const clip = clips.find((c) => c.file === file && c.shot === shot);
  if (
    !clip ||
    !seconds(clip.reviewSeconds) ||
    !clip.observations?.trim() ||
    !criteria.every((key) =>
      ["pass", "fail", "inconclusive"].includes(clip.scores?.[key]),
    ) ||
    (clip.scores.usability === "pass" &&
      criteria.some((key) => clip.scores[key] !== "pass"))
  )
    throw Error(
      `Score ${file} independently, record observations and time the review. A pass requires all seven passes.`,
    );
  return {
    ...clip,
    outcome: clip.scores.usability,
    renderSeconds,
    peakVramBytes,
  };
}

function combination(draft?: Score, final?: Score) {
  if (!draft || !final || draft === "inconclusive" || final === "inconclusive")
    return "inconclusive";
  return `${draft}/${final}` as const;
}
function countOutcomes(key: string) {
  const counts = {
    "pass/pass": 0,
    "pass/fail": 0,
    "fail/pass": 0,
    "fail/fail": 0,
    inconclusive: 0,
  };
  for (const { draft, final } of pairs)
    counts[combination(draft.scores?.[key], final.scores?.[key])]++;
  return counts;
}
let avoidedSeconds = 0;
let confirmedWasteSeconds = 0;
function checkInputs(shot: Shot) {
  const pair = attempts.filter((a) => a.shot === shot.id);
  for (const { pass, graph, take, referenceHashes, failure } of pair) {
    if (failure && !graph) continue;
    const expected = structuredClone(template);
    expected["92"].inputs.filename_prefix = `filmMaker/${take?.id}`;
    expected["129"].inputs.noise_seed = shot.seed;
    Object.assign(expected["136"].inputs, {
      prompt: shot.prompt,
      width: pass === "draft" ? 512 : 1024,
      height: pass === "draft" ? 288 : 576,
    });
    for (const loader of ["137", "139"])
      expected[loader].inputs.image = graph?.[loader].inputs.image;
    if (
      !isDeepStrictEqual(graph, expected) ||
      take?.profile !== profile ||
      !isDeepStrictEqual(
        take?.references?.map((r) => r.role),
        ["Character", "Setting"],
      ) ||
      !isDeepStrictEqual(
        take.references?.map((r) => r.image.sha256),
        referenceHashes,
      ) ||
      !isDeepStrictEqual(
        referenceHashes,
        pair.find((a) => a.referenceHashes)?.referenceHashes,
      )
    )
      throw Error(
        `Unmatched inputs for ${shot.id} ${pass}. Check the submitted graph and ordered references.`,
      );
  }
}
let retrySeconds = 0;
const finalExtras = new Map<string, number>();
function recordExtra(shot: string, pass: string, cost: number) {
  if (!["draft", "final"].includes(pass) || !shots.some((s) => s.id === shot))
    throw Error("Unknown shot or pass for extra costs.");
  if (pass === "final")
    finalExtras.set(shot, (finalExtras.get(shot) ?? 0) + cost);
}
for (const retry of retries) {
  if (
    !seconds(retry.renderSeconds) ||
    !Number.isFinite(retry.reviewSeconds) ||
    retry.reviewSeconds < 0
  )
    throw Error(
      "Record the shot, pass and measured render and review seconds for each retry.",
    );
  const cost = retry.renderSeconds + retry.reviewSeconds;
  recordExtra(retry.shot, retry.pass, cost);
  retrySeconds += cost;
}
let exceptionSeconds = draftExceptionSeconds;
if (!Number.isFinite(draftExceptionSeconds) || draftExceptionSeconds < 0)
  throw Error("Invalid exception review time.");
for (const review of exceptionReviews) {
  if (!seconds(review.seconds)) throw Error("Invalid exception review time.");
  recordExtra(review.shot, review.pass, review.seconds);
  exceptionSeconds += review.seconds;
}
const started = performance.now();
for (const shot of shots) checkInputs(shot);
let output = dir;
if (automated) {
  const checked = await verifyStudy(dir, {
    profile,
    template,
    shots,
    passes,
    attempts,
  });
  ({ output, clips } = await scoreStudy(dir, checked));
}
const pairs = shots.map(({ id }) => {
  const draft = result(id, "draft"),
    final = result(id, "final");
  const outcome = combination(draft.scores?.usability, final.scores?.usability);
  const finalCostSeconds =
    final.renderSeconds + final.reviewSeconds + (finalExtras.get(id) ?? 0);
  if (draft.outcome === "fail") avoidedSeconds += finalCostSeconds;
  if (outcome === "fail/fail") confirmedWasteSeconds += finalCostSeconds;
  const changed = criteria.filter(
    (c) => draft.scores && final.scores && draft.scores[c] !== final.scores[c],
  );
  const regressions = changed.filter(
    (c) => draft.scores?.[c] === "pass" && final.scores?.[c] === "fail",
  );
  const unresolved = criteria.filter(
    (c) =>
      !draft.scores ||
      !final.scores ||
      [draft.scores[c], final.scores[c]].includes("inconclusive"),
  );
  return {
    shot: id,
    finalCostSeconds,
    draft,
    final,
    combination: outcome,
    changed,
    regressions,
    unresolved,
  };
});
const byCriterion = Object.fromEntries(
  criteria.map((key) => [key, countOutcomes(key)]),
);
const counts = byCriterion.usability;
const passedDrafts = pairs.filter((p) => p.draft.outcome === "pass").length;
const renderSeconds = attempts.reduce((s, a) => s + a.elapsedMs / 1000, 0);
const reviewSeconds = clips.reduce((s, c) => s + c.reviewSeconds, 0);
const directSeconds = pairs.reduce((s, p) => s + p.finalCostSeconds, 0);
const evaluationSeconds = automated ? (performance.now() - started) / 1000 : 0;
const totalSeconds =
  renderSeconds +
  (automated ? evaluationSeconds : reviewSeconds) +
  retrySeconds +
  exceptionSeconds;
const report = {
  mode: automated ? "automated" : "manual",
  backend,
  profile,
  environment,
  passes,
  pairs,
  counts,
  byCriterion,
  prediction: {
    passedDrafts,
    passedFinalsGivenDraftPass: counts["pass/pass"],
    failedFinalsGivenDraftPass: counts["pass/fail"],
    unresolvedFinalsGivenDraftPass:
      passedDrafts - counts["pass/pass"] - counts["pass/fail"],
  },
  measured: {
    renderSeconds,
    reviewSeconds: automated ? 0 : reviewSeconds,
    evaluationSeconds,
    exceptionSeconds,
    exceptionReviews,
    retries,
    retrySeconds,
    totalSeconds,
    failures: attempts
      .filter((a) => a.failure)
      .map(({ shot, pass, failure }) => ({ shot, pass, failure })),
  },
  estimated: {
    directRenderSeconds: pairs.reduce(
      (sum, p) => sum + p.final.renderSeconds,
      0,
    ),
    directSeconds,
    extraSecondsBeforeSkipping: totalSeconds - directSeconds,
    unknownFinalsSkipped: pairs.filter(
      (p) => p.draft.outcome === "fail" && p.final.outcome === "inconclusive",
    ).length,
    skipRejectedDraftsSeconds: totalSeconds - avoidedSeconds,
    avoidedSeconds,
    lostUsableFinals: counts["fail/pass"],
    netSavingSeconds: avoidedSeconds - (totalSeconds - directSeconds),
    netSavingWithoutLostFinalsSeconds:
      confirmedWasteSeconds - (totalSeconds - directSeconds),
    breakEven:
      "Avoided final renders and reviews must exceed draft, review and additional retry costs. Skipping rejected drafts may lose usable finals. Costs exclude replacement of omitted shots.",
  },
  recommendation:
    "Keep manual review and direct rendering. Five pairs cannot qualify automatic promotion.",
};
const file = path.join(output, "report.json");
await writeFile(file, JSON.stringify(report, null, 2));
console.log(automated ? file : JSON.stringify(report, null, 2));
