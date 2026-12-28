// Read existing Automatic comparison studies. Direct finals need no scoring.
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FilmState } from "../shared/film.ts";

function criteria(name: string) {
  const common = { orderedActions: "", continuity: "", sound: "" };
  return name === "courier"
    ? {
        ...common,
        courierSpeaks: "",
        exactLine: "",
        redBoxOwnership: "",
        departureBeforeReveal: "",
        tickingWatch: "",
      }
    : {
        ...common,
        entersFromOutside: "",
        bicycleOutside: "",
        lampLights: "",
        looksBack: "",
      };
}

const save = (dir: string, file: string, value: object) =>
  writeFile(path.join(dir, file), JSON.stringify(value, null, 2));

async function scoreLongFilm(dir: string) {
  const load = async (name: string) =>
    JSON.parse(await readFile(path.join(dir, name), "utf8"));
  const run: {
    name: string;
    state: FilmState;
    environment: object;
    status: string;
    draft: { cutId: number; sha256: string };
    final: { cutId: number; sha256: string };
    interventions: number;
    elapsedMs: number;
    attempt: string;
    directEstimate: unknown;
    avoidedFinalRetakes: unknown;
  } = await load("result.json");
  if (
    !("draft" in run) ||
    run.status !== "awaiting review" ||
    run.interventions !== 0
  )
    throw Error("A verified unattended run is required.");
  const review = await load("review.json");
  const disagreements: string[] = [],
    inconclusive: string[] = [];
  let reviewSeconds = 0;
  for (const pass of ["draft", "final"] as const) {
    const cut = pass === "draft" ? run.state.retained : run.state.current;
    const score = review[pass];
    const hash = createHash("sha256")
      .update(await readFile(path.join(dir, `${pass}.mp4`)))
      .digest("hex");
    if (
      !cut?.repair?.passed ||
      cut.repair.attention ||
      cut.automatic?.acceptedAt ||
      !cut.automatic?.qualification ||
      cut.id !== run[pass].cutId ||
      score?.cutId !== cut.id ||
      hash !== run[pass].sha256 ||
      hash !== score.sha256
    )
      throw Error(`Review must match the verified automatic ${pass}.`);
    if (
      score.watchedWithSound !== true ||
      !Number.isFinite(score.reviewSeconds) ||
      score.reviewSeconds <= 0 ||
      typeof score.observations !== "string" ||
      !score.observations.trim()
    )
      throw Error(`Incomplete ${pass} review.`);
    reviewSeconds += score.reviewSeconds;
    for (const key of Object.keys(criteria(run.name))) {
      const mark = score.criteria?.[key];
      const label = `${pass}.${key}`;
      if (mark === "fail") disagreements.push(label);
      else if (mark === "inconclusive") inconclusive.push(label);
      else if (mark !== "pass") throw Error(`Incomplete review of ${label}.`);
    }
  }
  const report = {
    outcome: disagreements.length
      ? "failed"
      : inconclusive.length
        ? "inconclusive"
        : "fixture" in run.environment
          ? "synthetic"
          : "passed",
    disagreements,
    inconclusive,
    reviewSeconds,
    totalSeconds: run.elapsedMs / 1000 + reviewSeconds,
    automatic: {
      draft: run.state.retained?.repair,
      final: run.state.current?.repair,
    },
    review,
    attempt: run.attempt,
    directEstimate: run.directEstimate,
    avoidedFinalRetakes: run.avoidedFinalRetakes,
  };
  await save(dir, "report.json", report);
  return report;
}

const dir = process.argv[2];
if (!dir) throw Error("Provide a study directory with completed review.json.");
const report = await scoreLongFilm(dir);
console.log("Human comparison", report.outcome, "See report.json in", dir);
