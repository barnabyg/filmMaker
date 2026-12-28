import { existsSync } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Take } from "../shared/types.ts";

const read = async (file: string) => JSON.parse(await readFile(file, "utf8"));

export function pirateWarnings(
  run: { warnings?: string[]; reviewStatus?: string },
  score?: { failed: string[]; unresolved: string[] },
) {
  return [
    ...(run.warnings ?? []),
    ...(run.reviewStatus === "pending" ? ["Review interrupted."] : []),
    ...(score?.failed ?? []),
    ...(score?.unresolved ?? []),
  ];
}

// A resumed final can report the same take twice. Only charge its source
// frames once, while keeping both attempts and their elapsed times.
export async function reportPirate(dir: string) {
  const draftFile = path.join(dir, "draft.json");
  if (!existsSync(draftFile)) return;
  const repaired = (await read(draftFile)).repairedShot;
  const attempts = [];
  const sources = new Map<string, number>();
  let peakVramBytes = 0,
    interventions = 0,
    evaluationMs = 0,
    activeMs = 0,
    deliveredSeconds = 0;
  let incomplete = false;
  let startedAt = Infinity;
  let finishedAt = 0;
  for (const folder of repaired ? [path.dirname(dir), dir] : [dir]) {
    const files = await readdir(folder);
    for (const pass of ["draft", "final"]) {
      const reports = files
        .filter((f) => f.startsWith(`${pass}-attempt-`) && f.endsWith(".json"))
        .sort();
      if (files.includes(`${pass}.json`)) reports.push(`${pass}.json`);
      for (const name of reports) {
        const run = await read(path.join(folder, name));
        // Earlier drivers grouped cancellations with failed exports.
        const status =
          run.cut?.status === "cancelled" ? "cancelled" : run.status;
        const scoreName = `${pass}-score.json`;
        const score =
          run.reviewStatus !== "skipped" &&
          run.reviewStatus !== "pending" &&
          !run.evaluationError &&
          run.sha256 &&
          name === `${pass}.json` &&
          files.includes(scoreName)
            ? await read(path.join(folder, scoreName))
            : undefined;
        if (score && score.sha256 !== run.sha256)
          throw Error("Score does not match this export.");
        for (const take of run.takes as Take[]) {
          if (!take.submission?.promptId) continue;
          sources.set(
            take.id,
            take.media?.frames && take.media.fps
              ? take.media.frames / take.media.fps
              : (sources.get(take.id) ?? 0),
          );
        }
        if (
          run.videoRenders === null ||
          run.snapshotError ||
          (run.takes as Take[]).some(
            (t) => t.submission?.sentAt && !t.submission.promptId,
          )
        )
          incomplete = true;
        const evaluation = run.evaluationMs ?? score?.evaluationMs ?? 0;
        const elapsed = run.wallMs ?? run.elapsedMs + evaluation;
        startedAt = Math.min(startedAt, run.startedAt);
        finishedAt = Math.max(finishedAt, run.startedAt + elapsed);
        activeMs += elapsed + (run.exceptionSeconds ?? 0) * 1000;
        evaluationMs += evaluation;
        peakVramBytes = Math.max(
          peakVramBytes,
          run.peakVramBytes ?? 0,
          score?.peakVramBytes ?? 0,
        );
        interventions += run.interventions;
        if (pass === "final") deliveredSeconds = run.deliveredSeconds;
        attempts.push({
          pass,
          report: path.relative(dir, path.join(folder, name)),
          cutId: run.cut?.id,
          approved: run.approved === true,
          retry:
            !!run.previousAttempt || (pass === "final" && name !== reports[0]),
          repairedShot: run.repairedShot,
          outcome: score?.verdict ?? (run.sha256 ? "unscored" : status),
          technical: run.sha256 ? "verified" : status,
          reviewStatus:
            run.reviewStatus === "pending" ? "interrupted" : run.reviewStatus,
          warnings: pirateWarnings(run, score),
          elapsedMs: elapsed,
          exceptionSeconds: run.exceptionSeconds,
          evaluationMs: evaluation,
          evaluationError: run.evaluationError,
          selected: run.cut?.takeIds,
          exportSeconds: run.deliveredSeconds,
          unresolved: score?.unresolved,
          failed: score?.failed,
        });
      }
    }
  }
  const latest = attempts.at(-1);
  const warnings = attempts.flatMap((a) =>
    a.warnings.map((w) => `${a.pass} · ${w}`),
  );
  const decision =
    latest?.technical !== "verified"
      ? latest?.technical
      : latest.pass === "draft"
        ? "awaiting approval"
        : warnings.length
          ? "completed with warnings"
          : "verified";
  const seconds = [...sources.values()];
  const costIncomplete = incomplete || seconds.includes(0);
  const generatedSeconds = seconds.reduce((a, b) => a + b, 0);
  const study = {
    version: "pirate-cost@3",
    attempts,
    decision,
    warnings,
    wallClockMs: finishedAt - startedAt,
    activeMs,
    evaluationMs,
    peakVramBytes,
    interventions,
    approvals: attempts.filter((a) => a.approved).length,
    retries: attempts.filter((a) => a.retry).length,
    manualEdits: attempts.filter((a) => a.pass === "draft" && a.repairedShot)
      .length,
    videoRenders: sources.size,
    generatedSeconds,
    deliveredSeconds,
    costIncomplete,
    generatedPerDeliveredSecond:
      deliveredSeconds && !costIncomplete
        ? generatedSeconds / deliveredSeconds
        : null,
    deliveryMs: deliveredSeconds && !costIncomplete ? activeMs : null,
  };
  await writeFile(path.join(dir, "study.json"), JSON.stringify(study, null, 2));
  return study;
}
