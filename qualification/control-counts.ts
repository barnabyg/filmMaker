import type { Verdict } from "../shared/review-score.ts";

export interface Result {
  category: string;
  expected: "pass" | "fail";
  actual: Verdict;
}

// Only the pre-labelled event counts. A different problem in the same shot
// cannot earn credit for detecting the error we put in the control.
export function count(rows: Result[]) {
  const countOutcomes = (
    expected: Result["expected"],
    actual: Result["actual"],
  ) =>
    rows.filter((r) => r.expected === expected && r.actual === actual).length;
  return {
    cases: rows.length,
    hits: countOutcomes("fail", "fail"),
    correctPasses: countOutcomes("pass", "pass"),
    missedCritical: countOutcomes("fail", "pass"),
    falseAlarms: countOutcomes("pass", "fail"),
    unresolved:
      countOutcomes("pass", "inconclusive") +
      countOutcomes("fail", "inconclusive"),
    unresolvedCritical: countOutcomes("fail", "inconclusive"),
  };
}
