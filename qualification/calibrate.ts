import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Cut } from "../shared/film.ts";
import type { Verdict } from "../shared/review-score.ts";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";
import {
  diagramFormat,
  visualControls,
  writeVisualControl,
} from "./visual-controls.ts";

interface Result {
  category: string;
  expected: "pass" | "fail";
  actual: Verdict;
}

// Only the pre-labelled event counts. A different problem in the same shot
// cannot earn credit for detecting the error we put in the control.
function count(rows: Result[]) {
  const countOutcomes = (
    expected: Result["expected"],
    actual: Result["actual"],
  ) =>
    rows.filter((r) => r.expected === expected && r.actual === actual).length;
  return {
    cases: rows.length,
    hits: countOutcomes("fail", "fail"),
    correctPasses: countOutcomes("pass", "pass"),
    missedCritical: countOutcomes("fail", "pass"),
    falseAlarms: countOutcomes("pass", "fail"),
    unresolved:
      countOutcomes("pass", "inconclusive") +
      countOutcomes("fail", "inconclusive"),
    unresolvedCritical: countOutcomes("fail", "inconclusive"),
  };
}

async function pictures(dir: string) {
  const { assessVisual } = await import("../server/visual-review.ts");
  const rows = [];
  for (const control of visualControls) {
    const { id, category, expected, shot, event } = control;
    const file = path.join(dir, `${id}.mp4`);
    await writeVisualControl(control, file);
    const board = blankStoryboard();
    board.shots = control.shots.map((s) => ({
      ...blankShot(),
      ...s,
      duration: diagramFormat.duration,
    }));
    const cut: Cut = {
      id: rows.length + 1,
      projectId: "controls",
      status: "ready",
      board,
      settings: diagramFormat.settings,
      takeIds: board.shots.map((s) => s.id),
    };
    // The longest control is four seconds. Allow 15 s per FFmpeg call.
    const report = await assessVisual(cut, file, 15000);
    const evidence = report.assessments?.[shot - 1]?.[event];
    const actual = evidence?.verdict ?? "inconclusive";
    rows.push({
      id,
      category,
      expected,
      actual,
      shot,
      event,
      evidence,
      seconds: evidence && evidence.frame / cut.settings.fps,
      issue: report.issue,
      evaluator: report.score.evaluator,
      source: report.model ? "vision" : "unavailable",
      sha256: createHash("sha256")
        .update(await readFile(file))
        .digest("hex"),
      samples: report.shots.map((frames) => frames.map((f) => f.frame)),
      motion: report.motion,
    });
    console.log(id, actual, report.issue ?? evidence?.observation);
  }
  return rows;
}

const [mode, output, speechDir] = process.argv.slice(2);
if (mode !== "picture" && mode !== "audio")
  throw Error("Choose picture or audio.");
const dir = path.resolve(
  output ?? path.join("projects", "calibration", String(Date.now())),
);
await mkdir(path.dirname(dir), { recursive: true });
await mkdir(dir);
// Studio modules open a database at import. Never lock a filmmaker's library.
process.env.FILMMAKER_LIBRARY = path.join(dir, "library");
process.env.FILMMAKER_MANAGE_QWEN = "0";
const started = Date.now();
const cases =
  mode === "picture"
    ? await pictures(dir)
    : await (await import("./audio-controls.ts")).audioControls(dir, speechDir);
function groupedBy(field: "source" | "category") {
  return Object.fromEntries(
    [...new Set(cases.map((row) => row[field]))].map((name) => [
      name,
      count(cases.filter((row) => row[field] === name)),
    ]),
  );
}
const report = {
  version: 2,
  mode,
  startedAt: new Date(started).toISOString(),
  elapsedMs: Date.now() - started,
  totals: count(cases),
  categories: groupedBy("category"),
  sources: groupedBy("source"),
  cases,
};
const filename = path.join(dir, `${mode}.json`);
await writeFile(filename, JSON.stringify(report, null, 2), { flag: "wx" });
console.log(filename, report.totals);
