import { deepStrictEqual } from "node:assert";
import { z } from "zod";
import type { Verdict } from "../shared/review-score.ts";
import { plan, settings } from "./order-trial.ts";

const flag = z.enum(["yes", "no", "unknown"]);
const observation = z.strictObject({
  left: z.enum(["Alice", "Bob", "unknown"]),
  identityLoss: flag,
  swap: flag,
  unreadable: flag,
});
const ballot = z.record(z.string(), z.tuple([observation, observation]));
function counts(pairedSeeds: number) {
  return {
    withinShot: {
      swaps: 0,
      inconclusive: 0,
      misses: 0,
      falseAlarms: 0,
      positives: 0,
      negatives: 0,
    },
    boundaries: {
      planned: 0,
      reversed: 0,
      inconclusive: 0,
      compared: 0,
      correct: 0,
    },
    takes: 0,
    pairedSeeds,
    evaluatorPass: 0,
    evaluatorFail: 0,
    elapsedMs: 0,
    blackFrames: 0,
    complete: 0,
    unpaired: 0,
    scored: 0,
    unknown: 0,
    planned: 0,
    reversals: 0,
    bothReversed: 0,
    identityLoss: 0,
    identityUnknown: 0,
    swaps: 0,
    swapUnknown: 0,
    unreadable: 0,
    unreadableUnknown: 0,
    falseAlarms: 0,
    negatives: 0,
    misses: 0,
    positives: 0,
    inconclusive: 0,
  };
}
export function score(
  records: { black: number[]; elapsedMs: number }[],
  key: Record<string, number>,
  input: unknown,
  verdicts: Verdict[],
  samples: Verdict[][] = [],
) {
  const clips = plan();
  if (records.length > clips.length) throw Error("Render cap exceeded.");
  const ids = Object.keys(key).sort((a, b) => key[a] - key[b]);
  deepStrictEqual(
    ids.map((k) => key[k]),
    Array.from({ length: Math.floor(records.length / 2) }, (_, i) => i),
  );
  const scores = ballot.parse(input);
  for (const id of Object.keys(scores))
    if (!ids.includes(id)) throw Error("Wrong review package.");
  const pairedSeeds = Math.floor(records.length / 4);
  const result = {
    baseline: counts(pairedSeeds),
    candidate: counts(pairedSeeds),
  };
  for (const [i, record] of records.entries()) {
    const { condition, left } = clips[i];
    const count = result[condition];
    count.takes++;
    count.elapsedMs += record.elapsedMs;
    count.blackFrames += record.black.length;
    const o = scores[ids[Math.floor(i / 2)]]?.[i % 2];
    const checks = samples[i] ?? [];
    const observed = checks.includes("pass") && checks.includes("fail");
    const within = count.withinShot;
    if (observed) within.swaps++;
    if (
      !observed &&
      (record.black.length ||
        checks.length < 2 ||
        checks.includes("inconclusive"))
    )
      within.inconclusive++;
    else if (o?.swap === "yes") {
      within.positives++;
      if (!observed) within.misses++;
    } else if (o?.swap === "no") {
      within.negatives++;
      if (observed) within.falseAlarms++;
    }
    if (i % 2 === 0) {
      if (!records[i + 1]) count.unpaired++;
      continue;
    }
    count.complete++;
    for (const j of [i - 1, i]) {
      const boundary = count.boundaries;
      const check = samples[j]?.at(j === i ? 0 : -1);
      if (
        !check ||
        check === "inconclusive" ||
        records[j].black.includes(j === i ? 0 : settings.frames - 1)
      ) {
        boundary.inconclusive++;
        continue;
      }
      if (check === "pass") boundary.planned++;
      else boundary.reversed++;
      const human = scores[ids[(i - 1) / 2]]?.[j % 2].left;
      if (human && human !== "unknown") {
        boundary.compared++;
        if ((human === left) === (check === "pass")) boundary.correct++;
      }
    }
    const pair = (i - 1) / 2;
    const blackJoin =
      records[i - 1].black.includes(settings.frames - 1) ||
      record.black.includes(0);
    const verdict = blackJoin
      ? "inconclusive"
      : (verdicts[pair] ?? "inconclusive");
    if (verdict === "pass") count.evaluatorPass++;
    if (verdict === "fail") count.evaluatorFail++;
    if (verdict === "inconclusive") count.inconclusive++;
    const observations = scores[ids[pair]];
    if (!observations) continue;
    count.scored++;
    for (const [j, o] of observations.entries()) {
      if (o.identityLoss === "yes") count.identityLoss++;
      if (o.identityLoss === "unknown") count.identityUnknown++;
      if (o.swap === "yes") count.swaps++;
      if (o.swap === "unknown") count.swapUnknown++;
      if (o.unreadable === "yes" || records[i - 1 + j].black.length)
        count.unreadable++;
      else if (o.unreadable === "unknown") count.unreadableUnknown++;
    }
    const [outgoing, incoming] = observations.map((o) => o.left);
    if (outgoing === "unknown" || incoming === "unknown" || blackJoin) {
      count.unknown++;
      continue;
    }
    if (outgoing !== incoming) {
      count.reversals++;
      if (verdict !== "inconclusive") count.positives++;
      if (verdict === "pass") count.misses++;
    } else {
      if (outgoing === left) count.planned++;
      else count.bothReversed++;
      if (verdict !== "inconclusive") count.negatives++;
      if (verdict === "fail") count.falseAlarms++;
    }
  }
  return result;
}
