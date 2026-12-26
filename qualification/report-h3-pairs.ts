import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { WorkflowGraph } from "../server/generator.ts";
import type { Attempt } from "./h3-pairs.ts";

const dir = process.argv[2];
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
  shots,
  passes,
  attempts,
}: {
  profile: string;
  template: WorkflowGraph;
  environment: unknown;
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
type Score = "pass" | "fail" | "inconclusive";
interface Clip {
  file: string;
  shot: string;
  scores: Record<string, Score>;
  reviewSeconds: number;
  observations: string;
}
const {
  clips,
  retries,
}: {
  clips: Clip[];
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
  clips.length !== attempts.filter((a) => !a.failure).length
)
  throw Error(
    "Incomplete study. Expected five pairs and one review per playable clip.",
  );
const seconds = (n: number) => Number.isFinite(n) && n > 0;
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

const counts = {
  "pass/pass": 0,
  "pass/fail": 0,
  "fail/pass": 0,
  "fail/fail": 0,
  inconclusive: 0,
};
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
const pairs = shots.map((shot) => {
  checkInputs(shot);
  const { id } = shot;
  const draft = result(id, "draft"),
    final = result(id, "final");
  const combination = [draft.outcome, final.outcome].includes("inconclusive")
    ? "inconclusive"
    : `${draft.outcome}/${final.outcome}`;
  counts[combination as keyof typeof counts]++;
  if (draft.outcome === "fail")
    avoidedSeconds += final.renderSeconds + final.reviewSeconds;
  if (combination === "fail/fail")
    confirmedWasteSeconds += final.renderSeconds + final.reviewSeconds;
  const changed = criteria.filter(
    (c) => draft.scores && final.scores && draft.scores[c] !== final.scores[c],
  );
  return { shot: id, draft, final, combination, changed };
});
let retrySeconds = 0;
for (const retry of retries) {
  if (
    !seconds(retry.renderSeconds) ||
    !seconds(retry.reviewSeconds) ||
    !["draft", "final"].includes(retry.pass) ||
    !shots.some((s) => s.id === retry.shot)
  )
    throw Error(
      "Record the shot, pass and measured render and review seconds for each retry.",
    );
  retrySeconds += retry.renderSeconds + retry.reviewSeconds;
}
const renderSeconds = attempts.reduce((s, a) => s + a.elapsedMs / 1000, 0);
const reviewSeconds = clips.reduce((s, c) => s + c.reviewSeconds, 0);
const directSeconds = pairs.reduce(
  (s, p) => s + p.final.renderSeconds + p.final.reviewSeconds,
  0,
);
const totalSeconds = renderSeconds + reviewSeconds + retrySeconds;
const report = {
  profile,
  environment,
  passes,
  pairs,
  counts,
  measured: {
    renderSeconds,
    reviewSeconds,
    retries,
    retrySeconds,
    totalSeconds,
    failures: attempts
      .filter((a) => a.failure)
      .map(({ shot, pass, failure }) => ({ shot, pass, failure })),
  },
  estimated: {
    directSeconds,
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
await writeFile(path.join(dir, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
