import { h3Profile, pictureLabel } from "../shared/h3.ts";
import { effectiveInputs, inputTarget } from "../shared/production.ts";
import type { Storyboard, Shot } from "../shared/storyboard.ts";

export function referenceSource(board: Storyboard, shot: Shot) {
  switch (inputTarget(board, shot, "references").scope) {
    case "project":
      return "Project defaults";
    case "scene":
      return `Scene · ${shot.scene}`;
    default:
      return "Shot override";
  }
}

export function referenceUsage(board: Storyboard) {
  const usage = new Map<string, { index: number; label: string }[]>();
  board.shots.forEach((shot, index) => {
    const { references, profile } = effectiveInputs(board, shot);
    references.forEach(({ imageId, role }, slot) => {
      const uses = usage.get(imageId) ?? [];
      const picture =
        profile === h3Profile.id ? `${pictureLabel(slot)} · ` : "";
      uses.push({
        index,
        label: `Shot ${index + 1} · ${picture}${role} · ${referenceSource(board, shot)}${shot.locked ? " · Locked" : ""}`,
      });
      usage.set(imageId, uses);
    });
  });
  return usage;
}
