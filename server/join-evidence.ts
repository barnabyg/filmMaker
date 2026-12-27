import {
  evidenceProblem,
  type VisualAssessment,
  type VisualCheck,
} from "../shared/visual-review.ts";

const limited =
  /\b(?:occlu\w*|obscured|unclear|hidden|cropped|out of (?:the )?(?:frame|view)|not (?:visible|present|in (?:the )?frame)|cannot see|no longer visible|arm (?:gone|disappears)|angle alone)\b/i;

function uncertain(check: VisualCheck, reason: string): VisualCheck {
  return {
    ...check,
    verdict: "inconclusive",
    status: "uncertain",
    observation: `${reason} ${check.observation}`,
  };
}

// The two questions share a model. Agreement is corroboration, not a vote
// that can overrule a contradictory answer or incomplete visibility.
export function reconcileJoin(
  shot: VisualCheck,
  join: VisualCheck,
  comparison?: VisualCheck,
): VisualAssessment {
  const raw = { shot, join };
  const unreliable = (c: VisualCheck) =>
    !!evidenceProblem(c) || limited.test(c.observation);
  const ambiguous =
    !comparison ||
    join.verdict !== comparison.verdict ||
    unreliable(join) ||
    unreliable(comparison);
  const borrowed =
    shot.verdict === "fail" &&
    limited.test(shot.observation) &&
    /\b(?:discontinuity|continuity|across (?:the )?cut|join|previous shot|jump cut)\b/i.test(
      shot.observation,
    );
  return {
    shot: borrowed
      ? uncertain(shot, "View change alone cannot establish a failed action.")
      : shot,
    join: ambiguous
      ? uncertain(join, "Missing, obscured or conflicting join evidence.")
      : join,
    comparison,
    original: ambiguous || borrowed ? raw : undefined,
  };
}
