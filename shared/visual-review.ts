export const visualVersion = "picture@2";
type Verdict = "pass" | "fail" | "inconclusive";
export interface VisualFrame {
  frame: number;
  jpeg: string;
}
export interface VisualReview {
  status: "needs-attention" | "scored";
  score: { verdict: Verdict; evaluator: string };
  cutId: number;
  digest?: string;
  shots: VisualFrame[][];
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
