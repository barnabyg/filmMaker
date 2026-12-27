import type { Score, Verdict } from "./review-score.ts";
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
export interface VisualAssessment {
  identities?: IdentityFinding[];
  shot: VisualCheck;
  join?: VisualCheck;
  comparison?: VisualCheck;
  original?: { shot: VisualCheck; join: VisualCheck };
}

export function visualChecks(assessments: VisualAssessment[] = []) {
  return assessments.flatMap(({ shot, join, identities = [] }) =>
    join ? [join, shot, ...identities] : [shot, ...identities],
  );
}
