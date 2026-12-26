export interface VisualFrame {
  frame: number;
  jpeg: string;
}
export interface VisualReview {
  status: "needs-attention";
  cutId: number;
  digest?: string;
  shots: VisualFrame[][];
  model?: string;
  assessments?: VisualAssessment[];
  issue?: string;
}
export interface VisualCheck {
  status: "consistent" | "issue" | "uncertain";
  frame: number;
  observation: string;
}
export interface VisualAssessment {
  shot: VisualCheck;
  join?: VisualCheck;
}
