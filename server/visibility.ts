import { StoryboardError } from "./storyboard.ts";
import type { Beat } from "./timed-plan.ts";

export interface Visibility {
  mustShow: string;
  mayShow: string;
  conceal: string;
  view: string;
  still: string;
}

export const visibilityGuide = (
  shot: number,
) => `Supply a top-level "reveal":{"subject":"precise visible feature that gives away the discovery","shot":${shot}} with the one-based first permitted reveal shot. Name only the physical evidence that gives away the discovery, regardless of angle or distance. Omit camera, viewpoint, lens and timing from subject. Exclude earlier clues. For example protect a distinct hull beneath a sail, or the watch inside a box.
On EACH beat include "visibility":{"mustShow":"required visible action or object","mayShow":"optional detail or empty string","view":"camera position and observer's line of sight"}. For a visible clue ahead, use a wide side profile that shows both observer and clue in front along the line of sight, or a viewpoint from behind the observer. Never place the clue over the shoulder in a frontal view. For a subsequent use facing camera, use a plain background. Hide the discovery in every earlier picture, state, action and background. Describe only the visible surface (e.g. a closed lid) without naming hidden contents. Make the clue physically plausible (e.g. a triangle of canvas above opaque fog). Each Setting or Opening image is checked against its picture.details. Give a short positive description of only what should be visible in this reference. Exclude actors from settings. Distinguish different compositions in picture details. The reveal shot must show the protected feature. For a point-of-view reveal use just the discovery setting, without a portrait of the observer. A cut to this view is itself the reveal.
Include reveal at the root, and scene, visibility and state in each beat. In state, for the SECOND and later occurrences of the same subject and attribute use start="" to inherit the exact previous value, unless a reason is given. EVERY H3 shot, even an insert, needs a reference. Only roles "Character" and "Setting" are valid for H3. A close-up of an object can use a single Setting of the object in its surroundings. Never add a Prop role.\n`;

function field(value: unknown, name: string, optional = false) {
  if (
    typeof value !== "string" ||
    (!optional && !value.trim()) ||
    value.length > 500
  )
    throw new StoryboardError(`Supply a concise ${name} for visibility.`);
  return value.trim();
}

// With the camera facing the observer, a background object over their
// shoulder is behind them. A camera looking over a shoulder from behind
// does not by itself contradict a forward sightline.
export function checkSightline(shot: number, required: string, view: string) {
  if (
    /\b(?:ahead|in front of (?:him|her|them|the observer))\b/i.test(required) &&
    /\b(?:from (?:the )?front|front[- ]facing|frontal|facing (?:the )?camera)\b/i.test(
      view,
    ) &&
    /\b(?:visible|appears?|seen|horizon|background)\b[^.!?]{0,80}\bover (?:his|her|their|the observer's) shoulder\b/i.test(
      view,
    )
  )
    throw new StoryboardError(
      `Shot ${shot}: a clue ahead cannot appear over the observer’s shoulder in a frontal view. Use a wide side profile showing the clue in front.`,
    );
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
    const view = field(v?.view, "camera and eyeline");
    checkSightline(beat.shot, mustShow, view);
    beat.visibility = {
      mustShow:
        beat.shot === reveal.shot
          ? `${mustShow}. Reveal ${subject}.`
          : mustShow,
      mayShow: field(v?.mayShow, "mayShow", true),
      view,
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
  issues: ReadonlyMap<number, unknown>,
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
