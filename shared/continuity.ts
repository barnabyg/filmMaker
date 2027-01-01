import { canonical as key, identityKind, identityProblem } from "./identity.ts";
import { isScreenAttribute } from "./blocking.ts";
import type { Shot } from "./storyboard.ts";

export interface Fact {
  identity?: boolean;
  subject: string;
  attribute: string;
  start: string;
  change: string;
  end: string;
  reason: string;
}

type Previous = {
  value: string;
  shot: number;
  identity: boolean;
  open: boolean;
};

// A cutaway hides a subject but leaves its last known conditions intact.
export function continuity(sequence: Fact[][], shots?: Shot[]) {
  const knownProps = new Map<string, string>();
  const known = new Map<string, Map<string, Previous>>();
  return sequence.map((state, i) => {
    let issue = "";
    const present = new Set(state.map((fact) => key(fact.subject)));
    const conditions: Fact[] = [];
    const entries: Fact[] = [];
    for (const subject of present) {
      const facts = state.filter((fact) => key(fact.subject) === subject);
      const prior = known.get(subject) ?? new Map<string, Previous>();
      known.set(subject, prior);
      for (const attribute of new Set([
        ...prior.keys(),
        ...facts.map((f) => key(f.attribute)),
      ])) {
        const matches = facts.filter((f) => key(f.attribute) === attribute);
        const fact = matches[0];
        // Screen order already carries between managed shots. Keep explicit
        // framing local, even when another fact brings the subject back.
        if (!fact && shots?.[i].blocking && isScreenAttribute(attribute))
          continue;
        entries.push(
          fact ?? {
            subject: facts[0].subject,
            attribute,
            start: "",
            change: "",
            end: "",
            reason: "",
          },
        );
        const previous = prior.get(attribute);
        // Legacy free-form facts may have the same attribute name.
        const identity = Boolean(
          (previous?.identity || fact?.identity) && identityKind(attribute),
        );
        const start = fact?.start.trim() || previous?.value || "";
        const costume = attribute === "costume";
        const end = fact?.end.trim() || (costume ? "" : start);
        const label = `${facts[0].subject} ${attribute}`;
        if (matches.length > 1) issue ||= `Use only one entry for ${label}.`;
        else if (!start)
          issue ||= `Specify the opening ${label} on its first appearance.`;
        else if (
          identity &&
          (fact?.change.trim() ||
            key(start) !== key(end) ||
            (previous && key(previous.value) !== key(start)))
        )
          issue ||= `Keep ${label} fixed. Track visible changes separately.`;
        else if (
          previous &&
          !previous.open &&
          key(previous.value) !== key(start) &&
          !fact?.reason.trim()
        )
          issue ||= `${label} starts “${start}” but was “${previous.value}” in shot ${previous.shot}. Match that value or give a reason for the discontinuity.`;
        else if (end && key(start) !== key(end) && !fact?.change.trim())
          issue ||= `Describe the visible change of ${label} from “${start}” to “${end}”.`;
        else if (!costume && fact?.change.trim() && !fact.end.trim())
          issue ||= `Specify the closing ${label} after the change.`;
        conditions.push({
          ...(identity && { identity }),
          subject: facts[0].subject,
          attribute,
          start,
          end,
          change: fact?.change.trim() ?? "",
          reason: fact?.reason.trim() ?? "",
        });
        // An opening costume is a fallback for the next shot, not a known ending.
        prior.set(attribute, {
          value: end || start,
          shot: i + 1,
          identity,
          open: !end,
        });
      }
    }
    issue ||= identityProblem(conditions, knownProps);
    if (conditions.length > 64)
      issue ||= "Limit the visible subjects to 64 continuity facts per shot.";
    return { conditions, issue, entries };
  });
}

export function continuityText(conditions: Fact[]) {
  return conditions
    .map(({ subject, attribute, start, change, end }) => {
      const label = `${subject} ${attribute}`;
      if (!end && key(attribute) === "costume")
        return `${label} starts as ${start}${change ? `, ${change}` : ""}.`;
      return `${label} ${change ? `starts as ${start}, ${change}, ends as ${end}` : `is ${start}`}.`;
    })
    .join(" ");
}

export function checkContinuity(shots: Shot[]) {
  const sequence = shots.map((shot) => shot.state?.facts ?? []);
  return continuity(sequence, shots).map(
    ({ conditions, issue, entries }, i) => {
      const shot = shots[i];
      issue ||= shot.blockingIssue ?? "";
      const text = continuityText(conditions);
      const stale =
        shot.state &&
        (text !== shot.state.applied ||
          !(shot.manualPrompt?.text ?? shot.prompt).includes(text));
      const message =
        issue ||
        (stale
          ? "Render prompt is stale. Update continuity in this shot."
          : "");
      return {
        conditions,
        text,
        issue,
        stale,
        message,
        entries,
        conceal: shot.state?.conceal,
      };
    },
  );
}

export function withContinuity(
  prompt: string,
  text: string,
  previous?: string,
) {
  if (previous && prompt.includes(previous))
    return prompt.replace(previous, () => text);
  const sound = "\n\noverall_soundscape:";
  if (prompt.includes(sound))
    return prompt.replace(sound, () => ` ${text}${sound}`);
  return `${prompt} ${text}`;
}
