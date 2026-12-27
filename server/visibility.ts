import { StoryboardError } from "./storyboard.ts";
import type { Beat } from "./timed-plan.ts";

export interface Visibility {
  mustShow: string;
  mayShow: string;
  conceal: string;
  view: string;
  still: string;
}

export const visibilityGuide = `Supply a top-level "reveal":{"subject":"precise visible feature that gives away the discovery","shot":4} with the one-based first permitted reveal shot. Name only the physical evidence that gives away the discovery, regardless of angle or distance. Omit camera, viewpoint, lens and timing from subject. Exclude earlier clues. For example protect a distinct hull beneath a sail, or the watch inside a box.
On EACH beat include "visibility":{"mustShow":"required visible action or object","mayShow":"optional detail or empty string","view":"camera position and observer's line of sight"}. Keep the clue in front of the observer, use a separate viewpoint if needed. Hide the discovery in every earlier picture, state, action and background. Describe only the visible surface (e.g. a closed lid) without naming hidden contents. Make the clue physically plausible (e.g. a triangle of canvas above opaque fog). Each Setting or Opening image is checked against its picture.details. Give a short positive description of only what should be visible in this reference. Exclude actors from settings. Distinguish different compositions in picture details. The reveal shot must show the protected feature.
Include reveal at the root, and scene, pictures, visibility and state in each beat. In state, for the SECOND and later occurrences of the same subject and attribute use start="" to inherit the exact previous value, unless a reason is given. EVERY H3 shot, even an insert, needs a nonempty pictures array. Only roles "Character" and "Setting" are valid for H3. A close-up of an object can use a single Setting of the object in its surroundings. Never add a Prop role.\n`;

function field(value: unknown, name: string, optional = false) {
  if (
    typeof value !== "string" ||
    (!optional && !value.trim()) ||
    value.length > 500
  )
    throw new StoryboardError(`Supply a concise ${name} for visibility.`);
  return value.trim();
}

export function applyVisibility(value: unknown, beats: Beat[]) {
  const { reveal, beats: items } = value as {
    reveal?: { subject: unknown; shot: number };
    beats: { visibility?: Partial<Visibility> }[];
  };
  if (!reveal || !Number.isInteger(reveal.shot) || !beats[reveal.shot - 1])
    throw new StoryboardError(
      "Identify the discovery and its one-based reveal shot.",
    );
  const subject = field(reveal.subject, "reveal subject");
  for (const [i, beat] of beats.entries()) {
    const v = items[i].visibility;
    const setting = beat.pictures?.find((p) => p.role !== "Character");
    const conceal = beat.shot < reveal.shot ? subject : "";
    const mustShow = field(v?.mustShow, "mustShow");
    beat.visibility = {
      mustShow:
        beat.shot === reveal.shot
          ? `${mustShow}. Reveal ${subject}.`
          : mustShow,
      mayShow: field(v?.mayShow, "mayShow", true),
      view: field(v?.view, "camera and eyeline"),
      still: setting?.details ?? "",
      conceal,
    };
  }
}

// A literal match on the action cannot certify the camera geometry or the
// background. Require an explicit check of the compiled prompt for each shot.
export function verifyVisibility(
  value: unknown,
  beats: Beat[],
  issues: Map<number, string>,
) {
  const { visibility } = value as {
    visibility?: { shot: number; eyeline: string; disclosure: string }[];
  };
  if (!Array.isArray(visibility) || visibility.length !== beats.length)
    throw new StoryboardError(
      "Check visibility and eyeline for every shot in order.",
    );
  for (const [i, beat] of beats.entries()) {
    const check = visibility[i];
    if (
      check?.shot !== beat.shot ||
      [check.eyeline, check.disclosure].some(
        (status) =>
          status !== "pass" && !(status === "issue" && issues.has(beat.shot)),
      )
    )
      throw new StoryboardError(
        `Shot ${beat.shot}: unresolved reveal or eyeline. Supply a correction in issues for an early disclosure or conflicting camera position.`,
      );
  }
}
