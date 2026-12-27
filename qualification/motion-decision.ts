import { event } from "./event-review.ts";
import { screen, assessTimeline, type Evidence } from "./temporal.ts";
import { measureMotion, type Mark } from "./relative-motion.ts";

export function combine(triple: Evidence[], marks: Mark[]) {
  const sections = triple.find((e) => e.question === "sections");
  const slide = triple.find((e) => e.question === "slide");
  const rigid = triple.find((e) => e.question === "rigid");
  const geometry = measureMotion(marks);
  if (
    !sections?.value ||
    !/\b(?:telescope|tube|brass|spyglass|barrel)\b/i.test(
      sections.observation ?? "",
    ) ||
    !slide ||
    !rigid ||
    !/\b(?:rings?|joints?|sections?|boundaries|bands?)\b/i.test(
      sections.observation ?? "",
    ) ||
    /\b(?:no|not|unclear|occluded|obscured|hidden|cannot|only one)\b/i.test(
      sections.observation ?? "",
    )
  )
    return event(
      "inconclusive",
      sections,
      "Two comparable joints not identified by vision.",
    );
  if (geometry.verdict === "inconclusive")
    return event(geometry.verdict, sections, geometry.reason);
  const extending = geometry.verdict === "pass";
  // A vote cannot overturn a conflicting visible measurement. Non-extension
  // can be contraction as well as stable spacing.
  if (
    (slide.value !== null && slide.value !== extending) ||
    (rigid.value !== null && rigid.value !== (geometry.rigid ?? false)) ||
    slide.flag ||
    rigid.flag
  )
    return event(
      "inconclusive",
      sections,
      "Vision conflicts with measured motion.",
    );
  return event(geometry.verdict, sections, geometry.reason);
}

function comparable(e: Evidence) {
  return (
    e.value === true &&
    /cuffs?/i.test(e.observation ?? "") &&
    !/\b(?:no|not|unclear|missing|hidden|only one|cannot)\b/i.test(
      e.observation ?? "",
    )
  );
}

// Raw replies remain available. A closer look can support the original
// claim, never replace a supported contradiction or prove an unseen eye.
export function reconcile(raw: Evidence[]) {
  const observations = structuredClone(raw);
  screen(observations);
  const changes: string[] = [];
  const result = observations.filter((e) => {
    if (e.question !== "sleeves") return true;
    const probe = observations.find(
      (p) =>
        p.question === "cuffs" &&
        p.frame === e.frame &&
        p.comparedTo === e.comparedTo,
    );
    if (!probe) return true;
    if (typeof e.comparedTo === "number") {
      // An in-shot comparison can expose a discrepancy. Never count it
      // as evidence of a match to the portrait.
      return comparable(probe) && e.value === false;
    }
    if (
      !comparable(probe) &&
      /(?:no (?:visible )?(?:gloves or )?cuffs|cuffs? (?:not visible|hidden|obscured))/i.test(
        e.observation ?? "",
      )
    ) {
      const mismatch = /\b(?:different|mismatch|inconsistent|differs?)\b/i.test(
        e.observation ?? "",
      );
      if (!mismatch) {
        changes.push(
          `Frame ${e.frame}: non-comparable cuffs. Withhold the comparison.`,
        );
        e.value = null;
        e.flag = "Cuffs not comparable";
      }
    }
    return true;
  });
  for (const eye of result.filter((e) => e.question === "looking")) {
    const gap = result.find(
      (e) => e.question === "separation" && e.frame === eye.frame,
    );
    if (!gap) continue;
    const text = gap.observation ?? "";
    const visible =
      gap.value === true &&
      /\b(?:gap|space|apart|separated)\b/i.test(text) &&
      /\beyes?\b/i.test(text) &&
      /\b(?:eyepiece|telescope|lens)\b/i.test(text) &&
      !/\b(?:not|no|hidden|unclear|cropped|obscured)\b/i.test(text);
    if (visible && eye.value === true) {
      eye.value = null;
      eye.flag = "Conflicting gap and contact";
      changes.push(`Frame ${eye.frame}: conflicting contact and gap.`);
    } else if (
      visible &&
      eye.value === null &&
      eye.answer === "no" &&
      /\bnot (?:directly )?(?:against|at) (?:the )?eye\b/i.test(
        eye.observation ?? "",
      )
    ) {
      eye.value = false;
      eye.flag = undefined;
      changes.push(`Frame ${eye.frame}: full view confirms separation.`);
    }
  }
  return { observations: result, changes };
}

export function replay(
  shots: Parameters<typeof assessTimeline>[0],
  raw: Evidence[],
  marks: Map<number, Mark>,
) {
  const { observations, changes } = reconcile(raw);
  const timeline = assessTimeline(shots, observations, (triple) => {
    const { comparedTo, middle, frame } = triple[0];
    if (
      typeof comparedTo !== "number" ||
      middle === undefined ||
      !(comparedTo < middle && middle < frame)
    )
      return event(
        "inconclusive",
        triple[0],
        "Missing or unordered motion samples.",
      );
    return combine(
      triple,
      [comparedTo, middle, frame].map((n) => marks.get(n) ?? null),
    );
  });
  // Non-comparable late samples cannot silently disappear into a positive
  // majority of other poses. Preserve uncertainty on the affected check.
  const disputed = observations.find(
    (e) => e.question === "sleeves" && e.flag === "Cuffs not comparable",
  );
  if (disputed && timeline.events.continuity.verdict === "pass")
    timeline.events.continuity = event(
      "inconclusive",
      disputed,
      "No comparable cuff evidence.",
    );
  const { clue, contact, reveal } = timeline.events;
  const disputedContact = observations.find(
    (e) =>
      e.question === "looking" &&
      e.flag === "Conflicting gap and contact" &&
      e.frame <= (contact.frame ?? Infinity),
  );
  if (disputedContact && contact.verdict === "pass")
    timeline.events.contact = event(
      "inconclusive",
      disputedContact,
      "Cannot establish first contact.",
    );
  const movement = timeline.changes.find(
    (c) => c.eligible && c.verdict === "pass",
  );
  const order =
    clue.frame !== undefined &&
    movement?.start !== undefined &&
    movement.frame !== undefined &&
    contact.frame !== undefined &&
    reveal.frame !== undefined &&
    [clue, timeline.events.contact, reveal, timeline.events.extension].every(
      (e) => e.verdict === "pass",
    )
      ? eventOrder(
          clue.frame,
          movement.start,
          movement.frame,
          contact.frame,
          reveal.frame,
        )
      : "inconclusive";
  return { ...timeline, order, adjustments: changes, observations };
}

export function eventOrder(
  clue: number,
  start: number,
  end: number,
  contact: number,
  hull: number,
) {
  return clue < start && start < end && end < contact && contact < hull
    ? "pass"
    : "fail";
}
