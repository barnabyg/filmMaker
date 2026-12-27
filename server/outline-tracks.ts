import { parseFacts, StoryboardError } from "./storyboard.ts";
import type { Fact } from "../shared/continuity.ts";
import type { Moment } from "./staging.ts";

export const trackGuide = `Use one top-level tracks array instead of state on each beat. Example of a static track: {"subject":"pilot","attribute":"costume","initial":"grey suit","shots":[1,2],"changes":[]}. Each track gives ONE enduring fact, its initial value and the shot numbers in which the subject appears. Include all visible shots even when unchanged. Skip shots when absent. Keep one costume per person and one relevant property per important object. Keep gestures, grips and camera visibility in action. Do not describe discovery as a physical change.
Cover ALL and ONLY the numbered requiredChanges with changes. One changing property per required change is sufficient. Use position for travel across a threshold, owner on the transferred object for a handover, length for extension, lid for opening. Give the value BEFORE the action as initial. Under changes supply only {"shot":N,"end":"resulting value"} with N the supplied moment number. A transfer occurs when the recipient takes the object, never on an earlier offer. Keep ordinary motion out of tracks. Do not treat an offer or an observation as a change. Never mention hidden contents or include future actions in the end value. Do not repeat starts. The studio applies the action and inherits each result until the next change. Include a prepared tool again in its use shot. After writing, check the shot numbers in changes exactly cover requiredChanges, with no extras.`;

function record(value: unknown, fields: string[]) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !fields.includes(key))
  )
    throw new StoryboardError(
      `Use only ${fields.join(", ")} for each continuity entry.`,
    );
  return value as Record<string, unknown>;
}

// Compile the local writer's sparse tracks into the existing editable facts.
// Never overwrite a conflicting start or infer a change from an adjacent beat.
export function trackStates(raw: unknown, moments: Moment[]) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 64 * moments.length)
    throw new StoryboardError(
      "Supply continuity tracks for the visible subjects.",
    );
  const states = moments.map((): Fact[] => []);
  const seen = new Set<string>();
  const required = moments.flatMap((m, i) =>
    m.kind === "change" || m.kind === "prepare" ? [i + 1] : [],
  );
  const covered = new Set<number>();
  for (const item of raw) {
    const { subject, attribute, initial, shots, changes } = record(item, [
      "subject",
      "attribute",
      "initial",
      "shots",
      "changes",
    ]);
    const [fact] = parseFacts([{ subject, attribute, start: initial }]);
    const label = `${fact.subject} ${fact.attribute}`;
    const key = JSON.stringify([fact.subject, fact.attribute]).toLowerCase();
    if (seen.has(key) || !fact.start)
      throw new StoryboardError(
        `Supply one track with a single initial value for ${label}.`,
      );
    seen.add(key);
    if (
      !Array.isArray(shots) ||
      !shots.length ||
      shots.length > moments.length ||
      shots.some(
        (n, i) =>
          !Number.isInteger(n) ||
          n <= (shots[i - 1] ?? 0) ||
          n > moments.length,
      ) ||
      !Array.isArray(changes) ||
      changes.length > shots.length
    )
      throw new StoryboardError(
        `List visible shots in ascending order and changes for ${label}.`,
      );
    const ends = new Map<number, string>();
    for (const delta of changes) {
      const { shot, end } = record(delta, ["shot", "end"]);
      if (
        typeof shot !== "number" ||
        !shots.includes(shot) ||
        ends.has(shot) ||
        !required.includes(shot) ||
        typeof end !== "string" ||
        !end.trim()
      )
        throw new StoryboardError(
          `Change ${label} only once per designated change or prepare shot. Use only ${required.join(", ") || "static facts"}. Include that shot in shots and supply its end.`,
        );
      ends.set(shot, end.trim());
      covered.add(shot);
    }
    let value = fact.start;
    for (const shot of shots) {
      const end = ends.get(shot) ?? "";
      if (end.toLowerCase() === value.toLowerCase())
        throw new StoryboardError(
          `Shot ${shot}: ${label} already has that value. Give a different end.`,
        );
      if (
        (moments[shot - 1].kind === "prepare" ||
          moments[shot]?.kind === "use") &&
        end &&
        !shots.includes(shot + 1)
      )
        throw new StoryboardError(
          `Include ${label} in the following use shot ${shot + 1}.`,
        );
      states[shot - 1].push({
        ...fact,
        start: shot === shots[0] ? fact.start : "",
        change: end ? moments[shot - 1].action : "",
        end,
      });
      value = end || value;
    }
  }
  const missing = required.filter((n) => !covered.has(n));
  if (missing.length)
    throw new StoryboardError(
      `Add a track with initial and different end for each missing change: ${missing.map((n) => `${n} ${moments[n - 1].action}`).join(", ")}.`,
    );
  return states;
}
