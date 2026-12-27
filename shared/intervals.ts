import type { AudioFinding } from "./audio.ts";
import type { Verdict } from "./review-score.ts";
import {
  evidenceProblem,
  visualChecks,
  type VisualReview,
  type IdentityFinding,
} from "./visual-review.ts";

export type Phase =
  "before" | "during" | "after" | "visible" | "absent" | "unknown";
export type ActionGoal = {
  action: string;
  change: boolean;
  stages?: [string, string, string];
};
export interface IntervalScan {
  frames: number;
  fps: number;
  actions: ActionGoal[];
  conceal?: string;
  points: {
    frame: number;
    phases: Phase[];
    disclosure?: "seen" | "clear" | "unknown";
  }[];
}
export type Witness = { action: string; start: number; end: number };
export interface Selection {
  offset: number;
  events: Witness[];
  coverage: number;
}

export function validScan({
  fps,
  frames,
  actions,
}: Pick<IntervalScan, "fps" | "frames" | "actions">) {
  return (
    Number.isSafeInteger(fps) &&
    fps >= 1 &&
    fps <= 120 &&
    Number.isSafeInteger(frames) &&
    frames > 0 &&
    frames <= fps * 60 &&
    actions.length > 0 &&
    actions.length <= 4
  );
}

// Source and cut intervals are both half-open, in export frames. A change
// needs the start, the motion itself and its outcome, in that order.
export function selectInterval(
  scan: IntervalScan,
  length: number,
  preferred: number,
  fixed = false,
): Selection | undefined {
  if (
    !validScan(scan) ||
    !Number.isSafeInteger(length) ||
    length < 1 ||
    !Number.isSafeInteger(preferred) ||
    preferred < 0
  )
    return;
  let best: Selection | undefined;
  for (
    let offset = fixed ? preferred : 0;
    offset + length <= scan.frames;
    offset++
  ) {
    if (fixed && offset !== preferred) break;
    const points = scan.points.filter(
      (p) => p.frame >= offset && p.frame < offset + length,
    );
    if (
      !points.length ||
      points[0].frame - offset >= scan.fps ||
      offset + length - 1 - points[points.length - 1].frame >= scan.fps ||
      points.some(
        (p, i) =>
          p.phases.length !== scan.actions.length ||
          p.phases.includes("unknown") ||
          (i > 0 &&
            (p.frame <= points[i - 1].frame ||
              p.frame - points[i - 1].frame > scan.fps)),
      )
    )
      continue;
    if (scan.conceal && points.some((p) => p.disclosure !== "clear")) continue;
    const events: Witness[] = [];
    let coverage = 0;
    for (const [i, goal] of scan.actions.entries()) {
      const first = events.at(-1)?.end ?? 1;
      const views = points.filter((p) => p.frame >= first - 1);
      if (goal.change) {
        const order = points
          .map((p) => ["before", "during", "after"].indexOf(p.phases[i]))
          .filter((n) => n >= 0);
        if (
          order.some((n, j) => j > 0 && n < order[j - 1]) ||
          points.some(
            (p) =>
              p.frame < first - 1 && ["during", "after"].includes(p.phases[i]),
          )
        )
          break;
        const motion = views.findIndex((p) => p.phases[i] === "during");
        if (motion < 1) break;
        const start = views
          .slice(0, motion)
          .findLast((p) => p.phases[i] === "before");
        const finish = views
          .slice(motion + 1)
          .find((p) => p.phases[i] === "after");
        if (!start || !finish) break;
        events.push({
          action: goal.action,
          start: start.frame,
          end: finish.frame + 1,
        });
      } else {
        if (
          i > 0 &&
          points.some((p) => p.frame < first && p.phases[i] === "visible")
        )
          break;
        const visible = views.filter((p) => p.phases[i] === "visible");
        const pair = visible.findIndex(
          (v, index) =>
            index > 0 &&
            v.frame - visible[index - 1].frame <= Math.ceil(scan.fps / 2),
        );
        if (pair < 1) break;
        coverage += visible.length / views.length;
        events.push({
          action: goal.action,
          start: visible[pair - 1].frame,
          end: visible[pair].frame + 1,
        });
      }
    }
    if (events.length !== scan.actions.length) continue;
    if (
      !best ||
      coverage > best.coverage ||
      (coverage === best.coverage &&
        Math.abs(offset - preferred) < Math.abs(best.offset - preferred))
    ) {
      best = { offset, events, coverage };
    }
  }
  return best;
}

export function matches(source: Selection, assembled: Selection, fps: number) {
  return (
    source.events.length === assembled.events.length &&
    source.events.every((e, i) => {
      const check = assembled.events[i];
      const start = e.start - source.offset,
        end = e.end - source.offset;
      return (
        e.action === check.action &&
        start < check.end &&
        check.start < end &&
        Math.max(Math.abs(check.start - start), Math.abs(check.end - end)) <=
          Math.ceil(fps / 2)
      );
    })
  );
}

export function checkAssembly(
  source: IntervalScan | undefined,
  assembled: IntervalScan,
  offset: number,
) {
  const action = selectInterval(assembled, assembled.frames, 0, true);
  const original =
    source && selectInterval(source, assembled.frames, offset, true);
  let problem: string | undefined;
  if (!original || !action)
    problem = "Missing ordered action or premature disclosure.";
  else if (
    source?.fps !== assembled.fps ||
    !matches(original, action, assembled.fps)
  )
    problem = "Source and assembled timings disagree.";
  return { action: action ?? null, problem };
}

export interface MotionRevision {
  takeId: string;
  action: string;
  fps: number;
  planned: { start: number; end: number };
  events: Witness[];
}
export interface SourceReview {
  shot: number;
  takeId: string;
  planned?: MotionRevision["planned"];
  scan: IntervalScan;
  best?: Selection;
  audio: AudioFinding[];
  identities: IdentityFinding[];
  problem?: string;
}
export interface IntervalPass {
  cutId: number;
  frames: number;
  picture: Verdict;
  audio: AudioFinding[];
  actions: (Selection | null)[];
  problems: string[];
}
export interface IntervalReview {
  digest: string;
  first: IntervalPass;
  revised?: IntervalPass;
  sources: SourceReview[];
}

// Require both sides of every join even if an overall score was supplied.
// "info" describes a track for which there was no requested cue.
export function cutProblems(
  count: number,
  picture: Pick<VisualReview, "score" | "assessments" | "issue">,
  audio: AudioFinding[],
) {
  const problems: string[] = [];
  if (
    picture.issue ||
    picture.score.verdict !== "pass" ||
    visualChecks(picture.assessments).some(
      (c) => c.verdict !== "pass" || evidenceProblem(c),
    )
  )
    problems.push("Picture or continuity unresolved.");
  for (let i = 0; i < count; i++) {
    const label = `Shot ${i + 1}`;
    const assessment = picture.assessments?.[i];
    const sound = audio.filter((f) => f.shot === i + 1);
    if (!assessment?.shot) problems.push(`${label} · missing picture.`);
    if (
      i &&
      (assessment?.join?.verdict !== "pass" ||
        !sound.some((f) => f.check === "join" && f.verdict === "pass"))
    )
      problems.push(`${label} · unresolved join.`);
    if (
      !sound.some((f) => f.check === "cue" || f.check === "silence") ||
      sound.some((f) => f.kind !== "info" && f.verdict !== "pass")
    )
      problems.push(`${label} · soundtrack unresolved.`);
  }
  return problems;
}
