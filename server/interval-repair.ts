import { checkContinuity } from "../shared/continuity.ts";
import {
  hasSpeech,
  intentionalSilence,
  type AudioReport,
} from "../shared/audio.ts";
import {
  availableFrames,
  cutTimeline,
  fitsSource,
  type Cut,
  type RepairRun,
} from "../shared/film.ts";
import {
  selectInterval,
  matches,
  cutProblems,
  type IntervalPass,
  type SourceReview,
} from "../shared/intervals.ts";
import type { VisualReview } from "../shared/visual-review.ts";
import type { Take } from "../shared/types.ts";
import { filmPath } from "./assemble.ts";
import { assessAudio } from "./audio-evaluation.ts";
import { continuationImpacts } from "./continuations.ts";
import { identityProbes } from "./identity-review.ts";
import { actionGoals, scanActions } from "./interval-scan.ts";
import { inspectIdentities } from "./local-vision.ts";
import { editMix } from "./mix.ts";
import { checkTiming } from "./sound-plan.ts";
import { takePath } from "./takes.ts";
import { readFrames } from "./visual-review.ts";

type Input = {
  cut: Cut;
  run: RepairRun;
  picture: VisualReview;
  audio: AudioReport;
};
function verify(report: { digest?: string; issue?: string }, digest?: string) {
  if (report.issue || !digest || report.digest !== digest)
    throw Error(report.issue ?? "Vision evidence missing or weights changed.");
}

async function reviewSource(
  { cut, picture }: Input,
  i: number,
  take: Take,
): Promise<SourceReview> {
  const shot = cut.board.shots[i];
  const span = cutTimeline(cut)[i];
  const fps = cut.settings.fps;
  const file = takePath(take);
  if (!take.media) throw Error("Missing source media.");
  const frames = availableFrames(take.media, fps);
  // Wan sources are video-only by design. The assembler supplies silence
  // (or a protected carry), which is checked again on the encoded cut.
  const silentSource =
    take.profile.startsWith("wan-") &&
    !take.media.streams.includes("audio") &&
    !hasSpeech(cut.board, shot) &&
    (!shot.sound.trim() ||
      shot.sound === "Silent Wan" ||
      intentionalSilence(shot));
  const [{ scan, report }, sound] = await Promise.all([
    scanActions(file, fps, frames, actionGoals(shot), shot.state?.conceal),
    silentSource
      ? undefined
      : assessAudio(
          {
            ...cut,
            board: {
              ...cut.board,
              shots: [{ ...shot, duration: frames / fps }],
            },
            sourceOffsets: undefined,
            trims: undefined,
          },
          file,
        ),
  ]);
  verify(report, picture.digest);
  const length = span.sourceEnd - span.sourceStart;
  const best =
    selectInterval(scan, length, span.sourceStart, true) ??
    selectInterval(scan, length, span.sourceStart);
  const source: SourceReview = {
    shot: i + 1,
    takeId: take.id,
    scan,
    best,
    planned: shot.staging?.window,
    audio: sound?.findings ?? [
      {
        check: "silence",
        kind: "info",
        verdict: "inconclusive",
        shot: i + 1,
        start: 0,
        end: frames / fps,
        expected: "Video-only source",
        observed: "Silent Wan source. Verify the assembled soundtrack.",
      },
    ],
    identities: [],
  };
  const states = checkContinuity(cut.board.shots);
  if (states[i].message) source.problem = states[i].message;
  if (states[i].conditions.some((f) => f.identity)) {
    const views = [...picture.shots];
    const [samples] = await readFrames(
      file,
      [[...new Set([0, Math.floor(frames / 2), frames - 1])]],
      600000,
      416,
      undefined,
      fps,
    );
    views[i] = samples;
    const probes = identityProbes(states, views).filter(
      (p) => p.shot === i + 1 && p.kind !== "concealment",
    );
    const identity = await inspectIdentities(probes);
    verify(identity, picture.digest);
    source.identities = identity.findings;
    if (!probes.length || identity.findings.some((f) => f.verdict !== "pass"))
      source.problem = "Unresolved source identity or property.";
  }
  if (
    take.id === cut.takeIds[i] &&
    picture.assessments?.[i]?.identities?.some(
      (f) => f.kind !== "concealment" && f.verdict !== "pass",
    )
  )
    source.problem =
      "An interval change cannot resolve identity or property discrepancies.";
  if (!best)
    source.problem ??= "Missing ordered action or discovery not concealed.";
  if (
    source.audio.some(
      (f) =>
        f.check === "track" || (f.kind === "problem" && f.check !== "silence"),
    )
  )
    source.problem ??= "Source soundtrack unresolved.";
  return source;
}

// Re-read the encoded picture. No source judgement alone can accept an edit.
async function inspectCut(
  { cut, run, picture, audio }: Input,
  pass: IntervalPass,
) {
  const review = run.intervals;
  if (!review) throw Error("Missing interval review.");
  const timeline = cutTimeline(cut);
  const fps = cut.settings.fps;
  const { problems } = pass;
  verify(picture, review.digest);
  checkTiming(cut.board, fps, cut);
  if (
    pass.frames !== review.first.frames ||
    pass.frames !== timeline.at(-1)?.endFrame ||
    cut.media?.fps !== fps ||
    Math.abs(cut.media.duration - pass.frames / fps) > 1 / fps ||
    !cut.media.streams.includes("audio")
  )
    problems.push("Cut duration or streams changed.");
  problems.push(...cutProblems(timeline.length, picture, audio.findings));
  for (const [i, span] of timeline.entries()) {
    const shot = cut.board.shots[i];
    const label = `Shot ${i + 1}`;
    const length = span.endFrame - span.startFrame;
    const { scan, report } = await scanActions(
      filmPath(cut),
      fps,
      length,
      actionGoals(shot),
      shot.state?.conceal,
      span.startFrame,
    );
    verify(report, review.digest);
    const action = selectInterval(scan, length, 0, true);
    pass.actions.push(action ?? null);
    const source = review.sources.find(
      (s) => s.takeId === cut.takeIds[i] && s.shot === i + 1,
    );
    const original =
      source && selectInterval(source.scan, length, span.sourceStart, true);
    if (!original || !action)
      problems.push(
        `${label} · Missing ordered action or premature disclosure.`,
      );
    else if (!matches(original, action, fps))
      problems.push(`${label} · Source and assembled timings disagree.`);
    if (source?.problem) problems.push(`${label} · ${source.problem}`);
    if (
      scan.actions.some((g) => g.change) &&
      picture.motion?.[i]?.still !== false
    )
      problems.push(`${label} · motion unconfirmed.`);
  }
}

function propose(
  { cut, run, audio, picture }: Input,
  conflicts: (string | undefined)[],
) {
  const review = run.intervals;
  if (!review) throw Error("Missing first pass.");
  const candidate = structuredClone(cut);
  const decisions = [...run.decisions];
  for (const [i, span] of cutTimeline(cut).entries()) {
    const shot = cut.board.shots[i];
    const options = review.sources.filter(
      (s) => s.shot === i + 1 && s.best && !s.problem,
    );
    const current = options.find((s) => s.takeId === cut.takeIds[i]);
    const alternative = options.find((s) => s.takeId !== cut.takeIds[i]);
    // A favourable source answer cannot overrule measured stillness or
    // a failed cut. Prefer a new interval if the current one was incomplete.
    const failedPicture =
      picture.assessments?.[i]?.shot.verdict === "fail" ||
      (picture.motion?.[i]?.still &&
        current?.scan.actions.some((g) => g.change)) ||
      !review.first.actions[i];
    const failedJoin =
      picture.assessments?.[i]?.join?.verdict === "fail" ||
      picture.assessments?.[i + 1]?.join?.verdict === "fail" ||
      audio.findings.some(
        (f) =>
          f.check === "join" &&
          f.verdict === "fail" &&
          (f.shot === i + 1 || f.shot === i + 2),
      );
    const replace =
      current?.best?.offset === span.sourceStart &&
      (failedPicture || failedJoin) &&
      !conflicts[i] &&
      !hasSpeech(cut.board, shot);
    const selected =
      replace && alternative ? alternative : (current ?? alternative);
    if (!selected?.best)
      throw Error(
        `Shot ${i + 1} · No verified source interval. ${review.sources.find((s) => s.shot === i + 1)?.problem ?? ""}`,
      );
    const { takeId, best } = selected;
    const switchSource =
      takeId !== cut.takeIds[i] || best.offset !== span.sourceStart;
    const mute =
      intentionalSilence(shot) &&
      (switchSource ||
        audio.findings.some(
          (f) =>
            f.shot === i + 1 && f.check === "silence" && f.verdict === "fail",
        ));
    if (!switchSource && !mute) continue;
    if (conflicts[i]) throw Error(conflicts[i]);
    if (hasSpeech(cut.board, shot))
      throw Error(`Shot ${i + 1} · Protect the spoken line.`);
    if (switchSource) {
      candidate.takeIds[i] = takeId;
      candidate.sourceOffsets = {
        ...candidate.sourceOffsets,
        [shot.id]: best.offset,
      };
      const planned = shot.staging?.window;
      if (planned) {
        candidate.observedMotion = {
          ...candidate.observedMotion,
          [shot.id]: {
            takeId,
            action: shot.action,
            fps: cut.settings.fps,
            planned,
            events: best.events,
          },
        };
      }
    }
    if (mute)
      candidate.mix = editMix(candidate, { shotId: shot.id, mute: true });
    decisions.push({
      pass: cut.pass ?? "final",
      shot: i + 1,
      reason: switchSource
        ? "Keep ordered action"
        : "Restore intentional silence",
      change: `Take ${takeId} · offset ${best.offset} frames${mute ? " · mute" : ""}`,
      renders: [],
      previous: `${cut.takeIds[i]}:${span.offset}`,
      selection: `${takeId}:${best.offset}`,
    });
  }
  if (decisions.length === run.decisions.length) return;
  if (continuationImpacts(cut, candidate, new Set()).length)
    throw Error("This edit would invalidate dependent continuations.");
  checkTiming(candidate.board, candidate.settings.fps, candidate);
  candidate.status = "assembling";
  candidate.correctedFrom = cut.id;
  delete candidate.media;
  delete candidate.finishedAt;
  candidate.repair = { ...run, decisions, source: undefined };
  return candidate;
}

export async function reviewIntervals(
  input: Input,
  options: Take[][],
  conflicts: (string | undefined)[],
) {
  const { cut, run, picture, audio } = input;
  const pass: IntervalPass = {
    cutId: cut.id,
    frames: cut.media?.frames ?? 0,
    picture: picture.score.verdict,
    audio: audio.findings,
    actions: [],
    problems: [],
  };
  try {
    if (run.source) {
      run.intervals = {
        first: pass,
        sources: [],
        digest: picture.digest ?? "",
      };
      for (const [i, takes] of options.entries()) {
        for (const take of takes)
          run.intervals.sources.push(await reviewSource(input, i, take));
      }
    } else if (run.intervals) run.intervals.revised = pass;
    else throw Error("Missing first pass.");
    await inspectCut(input, pass);
    if (!run.source) {
      if (!pass.problems.length)
        run.passed = "Verified interval repair · no new renders.";
      else run.attention = pass.problems.join(" ");
      return;
    }
    const candidate = propose(input, conflicts);
    if (!candidate) {
      if (pass.problems.length) run.attention = pass.problems.join(" ");
      else run.passed = "Existing intervals verified.";
      return;
    }
    for (const [i, span] of cutTimeline(candidate).entries()) {
      const take = options[i].find((t) => t.id === candidate.takeIds[i]);
      if (!take?.media || !fitsSource(take.media, candidate.settings.fps, span))
        throw Error("Source interval unavailable.");
    }
    return { candidate, jobs: [] };
  } catch (e) {
    pass.problems.push((e as Error).message);
    run.attention = pass.problems.join(" ");
  }
}
