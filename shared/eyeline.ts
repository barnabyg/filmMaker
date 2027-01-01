import type { Shot } from "./storyboard.ts";

export type EyelineShot = Pick<Shot, "blocking" | "faceToFace" | "cast"> &
  Partial<Pick<Shot, "action">>;

// Only a visible member with mutual attention has a default eyeline.
// A momentary change of gaze leaves the saved screen order untouched.
export function eyeline(shot: EyelineShot, memberId: string) {
  const { blocking } = shot;
  if (!blocking || !shot.faceToFace || ("end" in blocking && blocking.end))
    return;
  const link = shot.cast?.find((c) => c.memberId === memberId);
  if (!link || !blocking.start.includes(memberId)) return;
  // Recognise common explicit overrides even if a planner leaves mutual
  // attention enabled. "Look at each other" still needs an in-frame direction.
  const override =
    /\b(?:glanc(?:e[sd]?|ing)|(?:look|gaze|stare|turn)(?:s|ed|ing)? (?:away|down|up|aside|back|left|right|into (?:the )?camera)|eyes? (?:closed|shut))\b/i;
  if (
    [shot.action, link.action, link.position].some(
      (text) => text && override.test(text),
    )
  )
    return;
  return blocking.start[0] === memberId ? "right" : "left";
}
