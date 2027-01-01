import type { CastInput } from "./cast.ts";
import type { Shot } from "./storyboard.ts";

export type Blocking = NonNullable<Shot["blocking"]>;

export function screenSide(text: string) {
  return /^(?:on (?:the )?)?(?:screen[ -]|viewer[’']s )?(left|right)(?: side)?$/i
    .exec(text.trim())?.[1]
    .toLowerCase();
}

export function applyBlocking({ start }: Blocking, cast: CastInput[]) {
  if (!start.every((id) => cast.some((p) => p.memberId === id))) return;
  for (const p of cast) {
    const side = start.indexOf(p.memberId);
    if (side < 0) continue;
    const position = p.position ?? "";
    const direction = side === 0 ? "screen left" : "screen right";
    p.position = screenSide(position)
      ? direction
      : [direction, position].filter(Boolean).join(", ");
  }
}
