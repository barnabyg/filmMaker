import {
  cutTimeline,
  fitsSource,
  remainingRenders,
  remainingRetakes,
  type Cut,
  type RepairRun,
} from "../shared/film.ts";
import { voiceInputs } from "../shared/voice-reference.ts";
import { automaticPrompt } from "../shared/production.ts";
import { reviewIntervals } from "./interval-repair.ts";
import { inspectPicture } from "./visual-review.ts";
import { reviewAudio } from "./audio-review.ts";
import { repairEvaluator, type Assessment } from "./repair-review.ts";
import { inheritedGuidance, findTake, newTake, takePath } from "./takes.ts";
import { randomInt } from "node:crypto";
import { inventory, checkTake } from "./capabilities.ts";
import type { Take } from "../shared/types.ts";
import { checkTiming } from "./sound-plan.ts";
import { continuationImpacts } from "./continuations.ts";
import { isDeepStrictEqual } from "node:util";
import { existsSync } from "node:fs";
import { db } from "./store.ts";
function availableTakes(cut: Cut): Take[] {
  return db
    .prepare(`
 SELECT DISTINCT t.record FROM cuts c JOIN json_each(c.record,'$.takeIds') choice
 JOIN takes t ON t.id=choice.value
 WHERE c.project_id=? AND json_extract(c.record,'$.pass') IS ?
 AND json_extract(t.record,'$.status')='ready'
 `)
    .all(cut.projectId, cut.pass ?? null)
    .map((row) => JSON.parse(String(row.record)));
}
function inputs({
  shotId,
  profile,
  prompt,
  settings,
  loras,
  references,
  openingImage,
  continuation,
  draftTakeId,
  voices,
}: Take) {
  return {
    shotId,
    profile,
    prompt,
    settings,
    loras,
    references,
    openingImage,
    continuation,
    draftTakeId,
    voices: voiceInputs(voices),
  };
}
function conflict(cut: Cut, n: number) {
  const shot = cut.board.shots[n - 1];
  if (!shot) return "Review the missing shot.";
  if (shot.locked) return `Shot ${n} is locked.`;
  if (
    shot.continuation?.takeId ||
    findTake(cut.takeIds[n - 1])?.continuation?.binding?.pinnedTake
  )
    return `Shot ${n} uses a pinned source.`;
  const manual =
    cut.manualSelections?.includes(shot.id) ??
    (cut.sourceOffsets?.[shot.id] !== undefined &&
      !cut.repair?.decisions.some((d) => d.shot === n));
  if (
    manual ||
    shot.state?.preserve ||
    cut.trims?.[shot.id] ||
    cut.mix?.[shot.id] ||
    Object.values(cut.mix ?? {}).some((edit) => edit.carryFrom === shot.id)
  )
    return `Shot ${n} has a manual edit.`;
}

type Failure = Extract<Assessment, { shot: number }>;

function chooseFootage(
  cut: Cut,
  run: RepairRun,
  result: Failure,
  available: Take[],
  take: Take,
) {
  const index = result.shot - 1;
  const shot = cut.board.shots[index];
  const pass = cut.pass ?? "final";
  const options = [];
  for (const { offset, takeId } of result.alternatives) {
    const selected = available.find((t) => t.id === (takeId ?? take.id));
    if (
      !selected?.media ||
      !isDeepStrictEqual(inputs(take), inputs(selected)) ||
      !existsSync(takePath(selected))
    )
      continue;
    const selection = `${selected.id}:${offset}`;
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      selection === selectionKey(cut, index) ||
      run.decisions.some(
        (d) =>
          d.pass === pass &&
          (d.previous === selection || d.selection === selection),
      )
    )
      continue;
    const candidate = {
      ...cut,
      takeIds: [...cut.takeIds],
      sourceOffsets: { ...cut.sourceOffsets, [shot.id]: offset },
    };
    candidate.takeIds[index] = selected.id;
    if (
      !fitsSource(
        selected.media,
        cut.settings.fps,
        cutTimeline(candidate)[index],
      )
    )
      continue;
    const impacts = continuationImpacts(cut, candidate, new Set());
    const change = `${selected.id === take.id ? "Source" : `Available take ${selected.id}`} offset ${offset} frames`;
    options.push({ candidate, impacts, change });
  }
  return options.sort((a, b) => a.impacts.length - b.impacts.length)[0];
}
function selectionKey(cut: Cut, index: number) {
  return (
    cut.takeIds[index] +
    ":" +
    (cut.sourceOffsets?.[cut.board.shots[index].id] ?? 0)
  );
}

function replacement(
  take: Take,
  prompt: string,
  seed: number,
  source?: Take["continuation"],
) {
  const job = newTake(
    { id: take.projectId, name: "" },
    prompt,
    seed,
    take.settings,
    {
      ...inheritedGuidance(take),
      openingImage: source ? undefined : take.openingImage,
      continuation: source ?? take.continuation,
    },
  );
  job.draftTakeId = take.draftTakeId;
  return job;
}

function retake(
  candidate: Cut,
  take: Take,
  result: Failure,
  available: Take[],
) {
  const shot = candidate.board.shots[result.shot - 1];
  if (result.status === "omission") {
    if (
      !candidate.pass ||
      shot.manualPrompt ||
      !shot.action.trim() ||
      take.prompt.includes(shot.action)
    )
      throw Error("Review the missing action in the draft prompt.");
    // Keep the visual action out of H3's separately compiled soundscape.
    shot.prompt = shot.prompt.replace(
      /(?=\n\noverall_soundscape:)|$/,
      () => ` ${shot.action}`,
    );
    const prompt = automaticPrompt(shot.prompt, {
      ...take,
      performances: candidate.board.brief.performances?.filter(
        (p) => p.shotId === shot.id,
      ),
    });
    if (prompt.length > 12000)
      throw Error("Corrected prompt exceeds 12000 characters.");
    return {
      job: replacement(take, prompt, take.seed),
      change: `Corrected draft prompt · ${shot.action}`,
    };
  }
  const used = new Set(
    available.filter((t) => t.shotId === shot.id).map((t) => t.seed),
  );
  let seed = randomInt(2 ** 32);
  while (used.has(seed)) seed = (seed + 1) % 2 ** 32;
  return {
    job: replacement(take, take.prompt, seed),
    change: `Fresh seed ${seed}`,
  };
}

async function prepareRepair(
  cut: Cut,
  run: RepairRun,
  result: Failure,
  available: Take[],
) {
  const pass = cut.pass ?? "final";
  const index = result.shot - 1;
  const take = findTake(cut.takeIds[index]);
  if (!take?.media) throw Error("Selected footage unavailable.");
  const option = chooseFootage(cut, run, result, available, take);
  const candidate: Cut = option?.candidate ?? structuredClone(cut);
  const impacts =
    option?.impacts ??
    continuationImpacts(cut, cut, new Set([cut.board.shots[index].id]));
  const renders = impacts.map((i) => i.shot);
  if (!option) renders.unshift(result.shot);
  for (const n of new Set([result.shot, ...renders])) {
    const issue = conflict(cut, n);
    if (issue) throw Error(issue);
    if (renders.includes(n) && remainingRetakes(run, pass, n) <= 0)
      throw Error(`Shot ${n} · ${pass} retake limit reached.`);
  }
  if (renders.length > remainingRenders(run))
    throw Error(
      `Render budget exhausted. This change needs ${renders.length} additional renders.`,
    );
  const jobs: Take[] = [];
  let change: string;
  if (option) change = option.change;
  else {
    const repair = retake(candidate, take, result, available);
    jobs.push(repair.job);
    candidate.takeIds[index] = repair.job.id;
    change = repair.change;
  }
  checkTiming(candidate.board, candidate.settings.fps, candidate);
  // One changed source. continuationImpacts returns its children before descendants.
  for (const impact of impacts) {
    const original = findTake(cut.takeIds[impact.shot - 1]);
    if (original?.status !== "ready")
      throw Error("Continuation source unavailable.");
    const child = replacement(original, original.prompt, original.seed, {
      ...impact.proposed,
      takeId: candidate.takeIds[impact.source - 1],
    });
    jobs.push(child);
    candidate.takeIds[impact.shot - 1] = child.id;
  }
  if (jobs.length) {
    const catalog = await inventory(),
      verified = new Set<string>();
    for (const job of jobs) await checkTake(job, catalog, verified);
  }
  const decision: RepairRun["decisions"][number] = {
    shot: result.shot,
    reason: result.reason,
    change,
    renders,
    selection: selectionKey(candidate, index),
    previous: selectionKey(cut, index),
    pass,
  };
  candidate.status = jobs.length ? "rendering" : "assembling";
  candidate.correctedFrom = run.source ?? cut.correctedFrom;
  delete candidate.finishedAt;
  delete candidate.media;
  candidate.repair = {
    ...run,
    source: undefined,
    correctedPrompt:
      (!option && result.status === "omission") || run.correctedPrompt,
    decisions: [...run.decisions, decision],
  };
  return { jobs, candidate };
}

export async function checkRepair(cut: Cut, source?: Cut) {
  const run = cut.repair;
  if (!run || !source) throw Error("Repair source unavailable.");
  // A later pass can inherit costs, never a verdict on earlier footage.
  delete run.passed;
  delete run.attention;
  const [picture, audio] = await Promise.all([
    inspectPicture(source),
    reviewAudio(source),
  ]);
  if (
    picture.cutId !== source.id ||
    audio.cutId !== source.id ||
    picture.shots.length !== source.takeIds.length ||
    source.takeIds.some(
      (_, index) => !audio.findings.some((f) => f.shot === index + 1),
    )
  ) {
    run.attention =
      "Incomplete footage checks. Inspect picture and sound manually.";
    return;
  }
  const available = availableTakes(cut);
  const result = await repairEvaluator.evaluate({
    cut: source,
    run,
    picture,
    audio,
    available,
  });
  if (result.status === "interval") {
    const options = cut.takeIds.map((id) => {
      const current = available.find((t) => t.id === id);
      return current
        ? available.filter(
            (t) =>
              t.media &&
              isDeepStrictEqual(inputs(t), inputs(current)) &&
              existsSync(takePath(t)),
          )
        : [];
    });
    return reviewIntervals(
      { cut: source, run, picture, audio },
      options,
      cut.takeIds.map((_, i) => conflict(cut, i + 1)),
    );
  }
  if (result.status === "pass") {
    run.passed = result.reason;
    return;
  }
  if (!("shot" in result)) {
    run.attention = result.reason;
    return;
  }
  try {
    return await prepareRepair(cut, run, result, available);
  } catch (error) {
    run.attention = `Shot ${result.shot} · ${result.reason}. ${(error as Error).message}`;
  }
}
