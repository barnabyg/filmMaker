import { randomUUID, createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { isDeepStrictEqual } from "node:util";
import {
  referenceVerdict,
  visibilityVersion,
} from "../server/reference-evidence.ts";
import { assessAudio } from "../server/audio-evaluation.ts";
import { reconcileJoin } from "../server/join-evidence.ts";
import { reviewScore } from "../shared/review-score.ts";
import {
  visualVersion,
  visualChecks,
  type VisualReview,
  type VisualCheck,
} from "../shared/visual-review.ts";
import type { Cut } from "../shared/film.ts";
import { monitor } from "./motion-memory.ts";
import { scoringControls } from "./scoring-controls.ts";
import { decide, jointChecks, schedule } from "./isolated-score.ts";
import { isolatedVersion, observations, shotsFor } from "./isolated-plan.ts";
import { readRasters } from "./motion-study.ts";
import { savedPirate, savedStudy } from "./saved-footage.ts";
import { studyCut } from "./h3-scoring.ts";
import type { Evidence } from "./temporal.ts";

const dir = path.resolve("projects/reliability", randomUUID());
const courier = "projects/courier/1798398475266";
const inserts = "projects/isolated/ba648004-3757-4488-95c4-a485ab9316b5";
const save = (name: string, data: unknown) =>
  writeFile(path.join(dir, `${name}.json`), JSON.stringify(data, null, 2), {
    flag: "wx",
  });
const hash = async (file: string) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
const json = async (file: string) =>
  JSON.parse(await readFile(`${file}.json`, "utf8"));
const rules = [
  "server/reference-evidence.ts",
  "server/transcribe.ts",
  "shared/visual-review.ts",
  "qualification/isolated-plan.ts",
  "server/ticking.ts",
  "server/audio-evaluation.ts",
  "server/join-evidence.ts",
  "server/local-vision.ts",
  "server/visual-review.ts",
  "qualification/broadside.ts",
  "qualification/isolated-score.ts",
  "qualification/motion-pair.ts",
  "qualification/relative-motion.ts",
  "qualification/control-counts.ts",
  "shared/review-score.ts",
  "qualification/scoring-controls.ts",
  "qualification/scoring-replay.ts",
];
async function freeze() {
  return Object.fromEntries(
    await Promise.all(rules.map(async (file) => [file, await hash(file)])),
  );
}

async function savedReferences(cut: Cut) {
  const db = new DatabaseSync(
    path.join(courier, "before-resume/library.sqlite"),
    { readOnly: true },
  );
  try {
    const row = db
      .prepare(
        "SELECT record FROM reference_checks WHERE project_id=? ORDER BY checked_at LIMIT 1",
      )
      .get(cut.projectId);
    const report = JSON.parse(String(row?.record));
    if (report.issue || !report.results.length)
      throw Error("Missing original reference evidence.");
    const results = [];
    for (const sample of report.results as {
      imageId: string;
      sha256: string;
      feature: string;
      required: boolean;
      present: VisualCheck;
      located: VisualCheck;
    }[]) {
      const file = path.join(
        courier,
        "library",
        cut.projectId,
        "images",
        `${sample.imageId}.png`,
      );
      if ((await hash(file)) !== sample.sha256)
        throw Error("Changed reference.");
      results.push({
        ...sample,
        revised: referenceVerdict(
          sample.feature,
          sample.required,
          sample.present,
          sample.located,
        ),
      });
    }
    await save("references", {
      ...report,
      results,
      revisedVersion: visibilityVersion,
    });
  } finally {
    db.close();
  }
}

async function isolated() {
  const summary = [];
  for (const phase of ["development", "framing"] as const) {
    for (const shot of shotsFor(phase)) {
      const root = path.join(inserts, phase, shot.kind);
      const prior = await json(`${root}-score`);
      const sha256 = await hash(`${root}.mp4`);
      const samples: Evidence[] = prior.evidence;
      if (
        prior.source !== sha256 ||
        prior.version !== "isolated@1" ||
        prior.issue ||
        !isDeepStrictEqual((await json(root)).shot, shot) ||
        !isDeepStrictEqual(
          samples.map((e) => [
            e.question,
            e.frame,
            e.region,
            e.middle,
            e.comparedTo,
          ]),
          schedule(shot.kind).map((p) => [
            p.question,
            p.frame,
            p.region,
            p.middle,
            p.reference,
          ]),
        )
      )
        throw Error(`Invalid isolated evidence ${root}`);
      const joints = ["lift", "draw", "extend"].includes(shot.kind)
        ? jointChecks(
            samples,
            readRasters(
              `${root}.mp4`,
              observations.motion,
              shot.width,
              shot.height,
            ),
          )
        : undefined;
      const result = decide(shot.kind, samples, joints);
      summary.push({
        phase,
        sha256,
        result,
        previous: prior.result,
        positiveTriples: joints?.triples.filter(
          (t) => t.decision.verdict === "pass" && !t.conflict,
        ).length,
      });
      await save(`${phase}-${shot.kind}`, {
        version: isolatedVersion,
        sha256,
        sourceScore: await hash(`${root}-score.json`),
        digest: prior.digest,
        result,
        joints,
      });
    }
  }
  return summary;
}

const recorded =
  process.argv[2] === "--recorded"
    ? "6f4bbd90-d583-4bca-87a4-ea10f0a92103"
    : undefined;

// Re-apply the rules to the raw responses. Keep the model fixed and
// confirm the same frames still come from the same movie.
async function recordedPicture(
  label: string,
  film: Film,
): Promise<VisualReview> {
  const { sampleCut } = await import("../server/visual-review.ts");
  const source = path.join("projects/reliability", String(recorded), label);
  const prior: {
    sha256: string;
    picture: Omit<VisualReview, "shots">;
    frames: number[][];
  } = await json(source);
  const { shots, motion } = await sampleCut(film.cut, film.file, 600000);
  const { picture, frames } = prior;
  if (
    prior.sha256 !== film.sha256 ||
    picture.cutId !== film.cut.id ||
    picture.issue ||
    !picture.assessments ||
    picture.assessments.length !== shots.length ||
    !isDeepStrictEqual(
      frames,
      shots.map((group) => group.map((f) => f.frame)),
    ) ||
    !isDeepStrictEqual(picture.motion, JSON.parse(JSON.stringify(motion)))
  )
    throw Error("Mismatched saved picture evidence.");
  const assessments = picture.assessments.map((entry, i) => {
    if (!i) return { shot: entry.shot };
    const { shot, join } = entry.original ?? entry;
    if (!join || !entry.comparison) throw Error("Missing saved comparison.");
    return reconcileJoin(shot, join, entry.comparison, {
      primary: [...frames[i - 1].slice(-1), frames[i][0]],
      comparison: [...frames[i - 1].slice(-2), ...frames[i].slice(0, 2)],
    });
  });
  return {
    ...picture,
    shots,
    assessments,
    ...reviewScore(picture.score.evaluator, visualChecks(assessments)),
  };
}
type Film = Pick<
  Awaited<ReturnType<typeof savedPirate>>,
  "cut" | "file" | "sha256"
>;
const backend = process.env.COMFYUI_URL ?? "";
if (
  !recorded &&
  (backend !== "http://127.0.0.1:8189" ||
    process.env.FILMMAKER_MOTION_DEVICE !== "nvidia:0")
)
  throw Error("Use the scoring launcher.");
await mkdir(dir, { recursive: true });
console.log("Replay", dir);
process.env.FILMMAKER_LIBRARY = path.join(dir, "evaluation");
process.env.FILMMAKER_MANAGE_QWEN = "0";
const frozen = await freeze();
const version = "scoring@2";
await save("plan", {
  version,
  recorded,
  visualVersion,
  visibilityVersion,
  isolatedVersion,
  frozen,
});
const development = scoringControls("development");
await save("development", development);
if (!development.passed) throw Error("Development controls failed.");
const start = Date.now(),
  stats = { samples: 0, peakVramBytes: 0 };
const stop = new AbortController();
const sampling = recorded ? undefined : monitor(backend, stats, stop.signal);
try {
  const { assessVisual } = await import("../server/visual-review.ts");
  const films: {
    label: string;
    sha256: string;
    elapsedMs: number;
    visual: string;
    sound: string;
    observationsSha256?: string;
  }[] = [];
  let digest = "";
  async function assessFilm(label: string, film: Film) {
    const { file, cut, sha256 } = film;
    if ((await hash(file)) !== sha256) throw Error(`Changed film ${label}`);
    const started = Date.now();
    const audio = await assessAudio(cut, file);
    const { shots, ...picture } = recorded
      ? await recordedPicture(label, film)
      : await assessVisual(cut, file);
    digest ||= picture.digest ?? "";
    const entry = {
      label,
      sha256,
      observationsSha256: recorded
        ? await hash(
            path.join("projects/reliability", recorded, `${label}.json`),
          )
        : undefined,
      elapsedMs: Date.now() - started,
      visual: picture.score.verdict,
      sound: audio.score.verdict,
    };
    await save(label, {
      ...entry,
      picture,
      frames: shots.map((group) => group.map((f) => f.frame)),
      audio,
    });
    if (
      picture.issue ||
      !digest ||
      picture.digest !== digest ||
      !picture.assessments?.length ||
      (cut.board.brief.performances?.length &&
        (!audio.transcriber || audio.transcriber.scripted))
    )
      throw Error(picture.issue ?? "Missing or changed evaluator.");
    films.push(entry);
    console.log("Replayed", label, entry.visual, entry.sound);
  }
  const { cut, exported } = await json(path.join(courier, "draft"));
  await savedReferences(cut);
  await assessFilm("courier", {
    file: path.join(courier, "draft.mp4"),
    cut,
    sha256: exported.sha256,
  });
  const edited: Cut = structuredClone(cut);
  edited.sourceOffsets = Object.fromEntries(
    edited.board.shots.map((s, i) => [s.id, [0, 24, 0, 120][i]]),
  );
  await assessFilm("manual", {
    file: path.join(courier, "The Red Box - recut.mp4"),
    cut: edited,
    sha256: "a17bb13a3102e4a83850a37a04efaeebc6f574c85979701fca4e51c6fe628296",
  });
  for (const id of ["1798318597505", "1798320946795", "1798377561932"]) {
    const source = await savedPirate(path.resolve("projects/pirate", id));
    await assessFilm(id, source);
  }
  const movement = await isolated();
  // H3 is an additional historical comparison. It must never prevent
  // validation of the courier and pirate fixtures.
  const train = await savedStudy().catch((error: unknown) => {
    console.warn(
      "Skipping optional train comparison.",
      (error as Error).message,
    );
    return undefined;
  });
  for (const { file, sha256, shot, pass } of train?.clips.filter(
    (c) => c.shot.line,
  ) ?? []) {
    const audio = await assessAudio(studyCut(shot), file);
    await save(`train-${pass}`, { sha256, audio });
  }
  if (
    (!recorded && !stats.samples) ||
    !isDeepStrictEqual(frozen, await freeze())
  )
    throw Error("Missing readings or rules changed.");
  const holdout = scoringControls("holdout");
  await save("holdout", holdout);
  const report = {
    version,
    qualified: false,
    development: development.totals,
    holdout: holdout.totals,
    films,
    movement,
    trainComparison: train ? "included" : "skipped",
    recorded,
    ...(recorded ? {} : stats),
    elapsedMs: Date.now() - start,
  };
  await save("report", report);
  console.log(
    "Complete",
    report.elapsedMs,
    recorded ? "Recorded observations" : report.peakVramBytes,
  );
  if (!holdout.passed) throw Error("Independent controls failed.");
} finally {
  stop.abort();
  await sampling;
}
