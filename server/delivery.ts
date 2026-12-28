import { visualChecks } from "../shared/visual-review.ts";
import type { Advice, Cut } from "../shared/film.ts";
import { inspectPicture } from "./visual-review.ts";
import { reviewAudio } from "./audio-review.ts";
import { db } from "./store.ts";
import { reviewScore } from "../shared/review-score.ts";

// The cut is already playable. Update only the reviewed channel on that exact
// cut, even if another review finishes or the filmmaker selects a new take.
function record(cut: Cut, channel: "picture" | "sound", advice: Advice) {
  if (!cut.delivery) return;
  // A later rescore must not erase a previously reported failure.
  const path = `$.delivery.${channel}`;
  const row = db
    .prepare("SELECT json_extract(record, ?) AS advice FROM cuts WHERE id=?")
    .get(path, cut.id);
  const previous: Advice | undefined = row?.advice
    ? JSON.parse(String(row.advice))
    : undefined;
  const combined: Advice = previous
    ? {
        verdict: reviewScore(channel, [previous, advice]).score.verdict,
        notes: [...new Set([...previous.notes, ...advice.notes])],
      }
    : advice;
  db.prepare(`UPDATE cuts SET record=json_set(record, ?, json(?))
    WHERE id=? AND project_id=? AND status='ready'`).run(
    path,
    JSON.stringify(combined),
    cut.id,
    cut.projectId,
  );
}

export async function pictureAdvice(cut: Cut) {
  try {
    const report = await inspectPicture(cut);
    const notes = visualChecks(report.assessments)
      .filter((c) => c.verdict !== "pass")
      .map(
        (c) =>
          `${(c.frame / cut.settings.fps).toFixed(2)} s · ${c.verdict} · ${c.observation}`,
      );
    if (report.issue) notes.unshift(report.issue);
    record(cut, "picture", { verdict: report.score.verdict, notes });
    return report;
  } catch (error) {
    record(cut, "picture", { verdict: "inconclusive", notes: [String(error)] });
    throw error;
  }
}

export async function soundAdvice(cut: Cut) {
  try {
    const report = await reviewAudio(cut);
    const notes = report.findings
      .filter((c) => c.verdict !== "pass")
      .map(
        (c) =>
          `Shot ${c.shot} · ${c.start}–${c.end} s · ${c.verdict} · ${c.expected} · ${c.observed}`,
      );
    record(cut, "sound", { verdict: report.score.verdict, notes });
    return report;
  } catch (error) {
    record(cut, "sound", { verdict: "inconclusive", notes: [String(error)] });
    throw error;
  }
}

// A restart must never resubmit a video or imply that an interrupted check passed.
export function interruptReviews() {
  for (const channel of ["picture", "sound"]) {
    const path = `$.delivery.${channel}`;
    db.prepare(`UPDATE cuts SET record=json_set(record, ?, json(?))
      WHERE status='ready' AND json_extract(record,'$.delivery.review')=1
      AND json_extract(record,?) IS NULL`).run(
      path,
      JSON.stringify({
        verdict: "inconclusive",
        notes: ["Review interrupted by studio restart."],
      }),
      path,
    );
  }
}
