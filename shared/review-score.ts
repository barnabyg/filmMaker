export type Verdict = "pass" | "fail" | "inconclusive";
export type Score = { verdict: Verdict; evaluator: string };
export const verdictLabels = {
  pass: "Pass",
  fail: "Fail",
  inconclusive: "Inconclusive",
};

// Confirmed problems survive incomplete coverage. A pass needs positive
// evidence for every check and a clean finish from the evaluator.
export function reviewScore(
  evaluator: string,
  checks: { verdict: Verdict }[],
  complete = true,
) {
  const verdict: Verdict = checks.some((check) => check.verdict === "fail")
    ? "fail"
    : complete &&
        checks.length &&
        checks.every((check) => check.verdict === "pass")
      ? "pass"
      : "inconclusive";
  return {
    status: verdict === "pass" ? "scored" : "needs-attention",
    score: { verdict, evaluator },
  } as const;
}
