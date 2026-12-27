import {
  evidenceProblem,
  type VisualAssessment,
  type VisualCheck,
} from "../shared/visual-review.ts";

export const limited =
  /\b(?:occlu\w*|obscured|unclear|hidden|cropped|out of (?:the )?(?:frame|view)|not (?:visible|present|in (?:the )?frame)|cannot (?:see|be identified|tell|determine)|no visible|no longer visible|arm (?:gone|disappears)|angle alone)\b/i;

// These checks can veto agreement, never infer a match on their own.
// Compare simple explicit claims only. An unrecognised construction
// cannot be used to assign an owner.
export function conflicts(first: string, second: string) {
  const holders = (s: string) =>
    [
      ...s.matchAll(
        /\b(?:(?:held by|(?:stays|remains) with|in the hands of) (?:the |a )?([\p{L}-]+)|([\p{L}-]+) (?:holds|keeps|carries|is holding))\b/giu,
      ),
    ].map((m) => (m[1] ?? m[2]).toLowerCase());
  const disjoint = (a: string[], b: string[]) =>
    a.length > 0 && b.length > 0 && !a.some((term) => b.includes(term));
  if (disjoint(holders(first), holders(second))) return true;
  for (const pattern of [
    /\b(?:open|closed)\b/g,
    /\b(?:black|white|red|green|blue|yellow|brown|orange|purple|pink|grey|gray)\b/g,
  ]) {
    const facts = (s: string) =>
      s.toLowerCase().replaceAll("grey", "gray").match(pattern) ?? [];
    if (disjoint(facts(first), facts(second))) return true;
  }
  return false;
}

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
  frames?: { primary: number[]; comparison: number[] },
): VisualAssessment {
  const raw = { shot, join };
  const unreliable = (c: VisualCheck, supplied?: number[]) =>
    !!evidenceProblem(c, supplied) || limited.test(c.observation);
  const ambiguous =
    !comparison ||
    join.verdict !== comparison.verdict ||
    unreliable(join, frames?.primary) ||
    unreliable(comparison, frames?.comparison) ||
    conflicts(join.observation, comparison.observation);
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
