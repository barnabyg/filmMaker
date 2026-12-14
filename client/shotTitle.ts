import type { Shot } from "../shared/storyboard.ts";

function excerpt(text: string, length: number) {
  const compact = text.trim().replace(/\s+/g, " ");
  const chars = Array.from(compact);
  return chars.length <= length
    ? compact
    : `${chars.slice(0, length).join("").trimEnd()}…`;
}

export function shotTitle(shot: Shot) {
  const scene = excerpt(shot.scene ?? "", 32);
  const description = excerpt(shot.action.trim() || shot.prompt, 64);
  return [scene, description].filter(Boolean).join(" · ") || "Untitled shot";
}
