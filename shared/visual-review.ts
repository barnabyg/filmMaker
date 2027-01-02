import type { Score, Verdict } from "./review-score.ts";
import type { Storyboard } from "./storyboard.ts";

// A revised plan can be compared to existing footage only while each
// planned interval still refers to the same shot in the assembled cut.
export function matchesPictureTimeline(source: Storyboard, plan: Storyboard) {
  return (
    source.fullTakes === plan.fullTakes &&
    source.shots.length === plan.shots.length &&
    source.shots.every((s, i) => {
      const next = plan.shots[i];
      return (
        s.id === next.id &&
        s.duration === next.duration &&
        s.profile === next.profile
      );
    })
  );
}
export const visualVersion = "picture@5";
export interface MotionEvidence {
  still: boolean;
  unchangedJoin?: boolean;
}
export interface VisualFrame {
  frame: number;
  jpeg: string;
}
export interface VisualReview {
  status: "needs-attention" | "scored";
  score: Score;
  cutId: number;
  digest?: string;
  shots: VisualFrame[][];
  motion?: MotionEvidence[];
  model?: string;
  assessments?: VisualAssessment[];
  issue?: string;
}
export interface VisualCheck {
  unavailable?: boolean;
  verdict: Verdict;
  status: "consistent" | "issue" | "uncertain";
  frame: number;
  observation: string;
}
export function evidenceProblem(
  check: VisualCheck | undefined,
  reference?: number | string | number[],
) {
  if (!check) return "No valid answer";
  const text = check.observation.trim();
  if (!text || /^(?:yes|no|unknown|uncertain|unclear)[.!?]?$/i.test(text))
    return "Missing observation";
  if (
    (check.status === "consistent" && /^no[,.:!]/i.test(text)) ||
    (check.status === "issue" && /^yes[,.:!]/i.test(text))
  )
    return "Contradictory answer";
  if (
    /\b(?:cannot compare|comparison is not possible|no comparison can be made)\b/i.test(
      text,
    )
  )
    return "Missing comparison";
  for (const [, number] of text.matchAll(/\bframe\s*(\d+)/gi)) {
    if (
      Number(number) !== check.frame &&
      !(Array.isArray(reference)
        ? reference.includes(Number(number))
        : Number(number) === reference)
    )
      return "Unsupplied frame";
  }
}
export interface IdentityTarget {
  kind: "identity" | "property" | "quantity" | "concealment";
  subject: string;
  shot: number;
  attribute: string;
  expected: string;
  anchor?: number;
  conceal?: string;
}
export interface IdentityFinding extends IdentityTarget, VisualCheck {
  frames: number[];
  version: string;
  support?: VisualCheck;
  contradiction?: VisualCheck;
}
export interface OrderFinding extends VisualCheck {
  expected: string;
  observed?: string;
  previousFrame?: number;
}
export interface VisualAssessment {
  gaze?: OrderFinding[];
  order?: OrderFinding[];
  orderJoin?: OrderFinding;
  identities?: IdentityFinding[];
  shot: VisualCheck;
  join?: VisualCheck;
  comparison?: VisualCheck;
  original?: { shot: VisualCheck; join: VisualCheck };
}

export function visualChecks(assessments: VisualAssessment[] = []) {
  return assessments.flatMap(
    ({ shot, join, identities = [], order = [], gaze = [], orderJoin }) => [
      ...(join ? [join] : []),
      shot,
      ...identities,
      ...order,
      ...gaze,
      ...(orderJoin ? [orderJoin] : []),
    ],
  );
}
