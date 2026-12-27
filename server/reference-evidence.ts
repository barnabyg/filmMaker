import { evidenceProblem, type VisualCheck } from "../shared/visual-review.ts";
export const visibilityVersion = "visibility@2";

// Only a matching exclusion on a required setting can qualify an otherwise
// positive description. Never strip denials when testing for a hidden object.
function description(text: string, required: string) {
  const exclusion = /,\s*no (objects|people)(?: visible)?[.]?$/i;
  const match = required.match(exclusion);
  if (
    !match ||
    match[1].toLowerCase() !== text.match(exclusion)?.[1].toLowerCase()
  )
    return text;
  const subject = text.replace(exclusion, "");
  const terms = required
    .replace(exclusion, "")
    .toLowerCase()
    .match(/[a-z]{4,}/g);
  return terms?.some((word) =>
    subject.toLowerCase().split(/\W+/).includes(word),
  )
    ? subject
    : text;
}

function supported(check?: VisualCheck, required = "") {
  if (!check || evidenceProblem(check)) return false;
  const absence =
    /\b(?:no|none|absent|missing|without|not visible|not present|not seen|cannot see)\b/i.test(
      check.verdict === "pass"
        ? description(check.observation, required)
        : check.observation,
    );
  // Two negative labels alone cannot clear a still when the descriptions
  // affirm a visible object. Require a negative observation or an explicit
  // account of what alone occupies the scene.
  if (check.verdict === "pass" && absence) return false;
  if (
    check.verdict === "fail" &&
    (/^yes\b/i.test(check.observation) ||
      (!absence && !/^only\b/i.test(check.observation)))
  )
    return false;
  // A "no" based on resolution or occlusion cannot establish absence.
  return !/\b(?:indistinct|obscured|unclear|uncertain|ambiguous|too (?:distant|small|far)|cannot (?:tell|determine|distinguish)|not (?:clearly|discernible|distinguishable)|no .{0,60}clearly|due to (?:distance|resolution))\b/i.test(
    check.observation,
  );
}

export function referenceVerdict(
  feature: string,
  required: boolean,
  present?: VisualCheck,
  located?: VisualCheck,
  issue?: string,
) {
  const visible =
    present?.verdict === "pass" && located?.verdict === "pass"
      ? true
      : present?.verdict === "fail" && located?.verdict === "fail"
        ? false
        : null;
  const verdict =
    visible === null ||
    issue ||
    !supported(present, required ? feature : "") ||
    !supported(located, required ? feature : "")
      ? "inconclusive"
      : visible === required
        ? "pass"
        : "fail";
  return verdict;
}
