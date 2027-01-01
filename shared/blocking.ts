import { canonical } from "./identity.ts";
import type { CastInput } from "./cast.ts";
import type { Shot } from "./storyboard.ts";

export type Blocking = NonNullable<Shot["blocking"]>;

export function reversed([left, right]: Blocking["start"]): Blocking["start"] {
  return [right, left];
}

export function followingOrder({ start, end, reverse }: Blocking) {
  return reverse?.scope === "shot" ? reversed(start) : (end ?? start);
}

export function isScreenAttribute(attribute: string) {
  return /^screen (position|side)$/i.test(attribute.trim());
}

export function isScreenFact(
  fact: { subject: string; attribute: string },
  name: string,
) {
  return (
    canonical(fact.subject) === canonical(name) &&
    isScreenAttribute(fact.attribute)
  );
}

export function screenSide(text: string) {
  return /^(?:on (?:the )?)?(?:screen[ -]|viewer[’']s )?(left|right)(?: side)?$/i
    .exec(text.trim())?.[1]
    .toLowerCase();
}

function pairVisible(
  start: Blocking["start"],
  cast: { memberId: string }[] = [],
) {
  return start.every((id) => cast.some((p) => p.memberId === id));
}

export function applyBlocking({ start, end }: Blocking, cast: CastInput[]) {
  if (!pairVisible(start, cast)) return;
  for (const p of cast) {
    const side = start.indexOf(p.memberId);
    if (side < 0) continue;
    const position = p.position ?? "";
    const opening = side === 0 ? "screen left" : "screen right";
    const direction = end
      ? `starts on ${opening}, crosses to ${end[0] === p.memberId ? "screen left" : "screen right"}`
      : opening;
    p.position = screenSide(position)
      ? direction
      : [direction, position].filter(Boolean).join(", ");
  }
}

export function previousOrder(
  shots: Shot[],
  index: number,
  startsScene = shots[index].newScene,
) {
  if (startsScene) return;
  for (let i = index - 1; i >= 0; i--) {
    const { blocking, newScene } = shots[i];
    if (blocking) return { order: followingOrder(blocking), number: i + 1 };
    if (newScene) return;
  }
}

export function blockingConflict(
  shots: Shot[],
  index: number,
  cast: { id: string; name: string }[],
) {
  const { blocking, blockingIssue } = shots[index];
  if (blockingIssue || !blocking) return blockingIssue;
  const name = (id: string) => cast.find((m) => m.id === id)?.name ?? id;
  const describe = ([a, b]: Blocking["start"]) =>
    `${name(a)} left, ${name(b)} right`;
  const links = shots[index].cast ?? [];
  const both = pairVisible(blocking.start, links);
  if (blocking.end && !both)
    return "Show both Cast members for the exchange of places.";
  if (both)
    for (const [side, id] of blocking.start.entries()) {
      const actual = screenSide(
        links.find((l) => l.memberId === id)?.position ?? "",
      );
      const expected = side ? "right" : "left";
      for (const fact of shots[index].state?.facts ?? []) {
        if (!isScreenFact(fact, name(id))) continue;
        const start = screenSide(fact.start);
        const end = screenSide(fact.end);
        const closing = blocking.end ? (side ? "left" : "right") : expected;
        if (start && start !== expected)
          return `${name(id)} expected screen ${expected}, found screen ${start} in opening facts.`;
        if (end && end !== closing)
          return `${name(id)} expected screen ${closing}, found screen ${end} in closing facts.`;
      }
      if (actual && actual !== expected)
        return `${name(id)} expected screen ${expected}, found screen ${actual} in Cast position.`;
    }
  const previous = previousOrder(shots, index);
  if (previous && blocking.start.every((id) => previous.order.includes(id))) {
    const expected = blocking.reverse
      ? reversed(previous.order)
      : previous.order;
    if (expected[0] !== blocking.start[0])
      return `Screen order after shot ${previous.number} expected ${describe(expected)}, found ${describe(blocking.start)}. Match the order, explain a camera reversal or start a new scene.`;
  } else if (blocking.reverse)
    return "Establish screen order before reversing the camera.";
}

export function updateOrder(
  shots: Shot[],
  index: number,
  changes: Partial<Shot>,
) {
  const next = [...shots];
  const shot = shots[index];
  next[index] = {
    ...shot,
    ...changes,
    blockingIssue: undefined,
    state: { ...(shot.state ?? { facts: [], applied: "" }), preserve: true },
  };
  if (!next[index].blocking) return next;
  // The edited pair now owns placement. Keep prose and single-shot framing.
  const { start } = next[index].blocking;
  if (shot.blocking?.start[0] !== start[0] && pairVisible(start, shot.cast)) {
    next[index].cast = shot.cast?.map((link) =>
      start.includes(link.memberId) && screenSide(link.position ?? "")
        ? { ...link, position: "" }
        : link,
    );
  }
  let order = followingOrder(next[index].blocking);
  for (let i = index + 1; i < shots.length; i++) {
    const s = shots[i];
    if (s.newScene || s.blockingIssue) break;
    const b = s.blocking;
    if (!b) continue;
    if (!b.start.every((id) => order.includes(id))) break;
    const start = b.reverse ? reversed(order) : order;
    if (start[0] === b.start[0]) {
      order = followingOrder(b);
      continue;
    }
    if (s.locked || (!b.inherited && !b.reverse)) break;
    const blocking = { ...b, start, end: b.end ? reversed(start) : undefined };
    next[i] = { ...s, blocking };
    order = followingOrder(blocking);
  }
  return next;
}
