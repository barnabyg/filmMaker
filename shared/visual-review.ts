import type { Score, Verdict } from "./review-score.ts";
export const visualVersion = "picture@4";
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
export interface VisualAssessment {
  shot: VisualCheck;
  join?: VisualCheck;
}

export function visualChecks(assessments: VisualAssessment[] = []) {
  return assessments.flatMap(({ shot, join }) =>
    join ? [join, shot] : [shot],
  );
}
