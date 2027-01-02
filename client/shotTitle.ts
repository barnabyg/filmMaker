import type { Shot } from "../shared/storyboard.ts";

function excerpt(text: string, length: number) {
  const compact = text.trim().replace(/\s+/g, " ");
  const chars = Array.from(compact);
  return chars.length <= length
    ? compact
    : `${chars.slice(0, length).join("").trimEnd()}…`;
}

export function shotTitle(shot: Shot, full = false) {
  const scene = shot.scene?.trim() ?? "";
  const description = shot.action.trim() || shot.prompt.trim();
  const parts = full
    ? [scene, description]
    : [excerpt(scene, 32), excerpt(description, 64)];
  return parts.filter(Boolean).join(" · ") || "Untitled shot";
}
