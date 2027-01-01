import {
  followingOrder,
  reversed,
  screenSide,
  type Blocking,
} from "../shared/blocking.ts";
import { checkContinuity, withContinuity } from "../shared/continuity.ts";
import { canonical } from "../shared/identity.ts";
import { h3Profile } from "../shared/h3.ts";
import type { Shot, CastMember } from "../shared/storyboard.ts";

const screenAttribute = /^screen (position|side)$/i;

function placement(shot: Shot, member: CastMember) {
  const position =
    shot.cast?.find((link) => link.memberId === member.id)?.position ?? "";
  const fact = shot.state?.facts.find(
    (f) =>
      canonical(f.subject) === canonical(member.name) &&
      screenAttribute.test(f.attribute.trim()),
  );
  const side = screenSide(fact?.start || position);
  if (side) return side;
  if (
    fact?.start ||
    /\b(left|right|cent(?:er|re)|unclear|unknown|ambiguous)\b/i.test(position)
  )
    return "ambiguous";
}

function transition(
  raw: unknown,
  order: Blocking["start"] | undefined,
  visible: CastMember[],
): Pick<Shot, "blockingIssue"> & Pick<Blocking, "end" | "reverse"> {
  if (raw == null) return {};
  if (!order || !raw || typeof raw !== "object" || !("kind" in raw))
    return {
      blockingIssue: "Clarify the opening screen order before changing sides.",
    };
  if (raw.kind === "exchange") {
    return visible.length === 2
      ? { end: reversed(order) }
      : { blockingIssue: "Show both Cast members exchanging places." };
  }
  if (
    (raw.kind === "reverse-shot" || raw.kind === "reverse-scene") &&
    "reason" in raw &&
    typeof raw.reason === "string" &&
    raw.reason.trim() &&
    raw.reason.length <= 240
  ) {
    return {
      reverse: {
        scope: raw.kind === "reverse-shot" ? "shot" : "scene",
        reason: raw.reason.trim(),
      },
    };
  }
  return {
    blockingIssue:
      "Explain the camera reversal and choose one shot or the rest of the scene.",
  };
}

// Resolve once on the assembled proposal, after all prompt groups and repairs.
export function establishBlocking(
  shots: (Shot & { screenTransition?: unknown })[],
  cast: CastMember[] = [],
) {
  let order: Blocking["start"] | undefined;
  let converted = false;
  const managed = new Set<number>();
  const planned = shots.map(({ screenTransition, ...shot }, i) => {
    if (shot.newScene) order = undefined;
    if (shot.blocking) {
      order = followingOrder(shot.blocking);
      return shot;
    }
    if (shot.profile !== h3Profile.id) return shot;
    const visible = cast.filter((m) =>
      shot.cast?.some((l) => l.memberId === m.id),
    );
    if (shot.locked || shot.state?.preserve || shot.manualPrompt) return shot;
    let inherited = !!order;
    if (visible.length === 2) {
      const [a, b] = visible;
      if (!order?.includes(a.id) || !order.includes(b.id)) order = undefined;
      const [first, second] = visible.map((m) => placement(shot, m));
      if (
        first === "ambiguous" ||
        second === "ambiguous" ||
        (first && first === second)
      ) {
        return {
          ...shot,
          blockingIssue: "Clarify the two Cast members’ screen positions.",
        };
      }
      if (first || second) {
        const placed: Blocking["start"] =
          first === "right" || second === "left" ? [b.id, a.id] : [a.id, b.id];
        if (order && placed[0] !== order[0]) {
          if (!transition(screenTransition, order, visible).reverse)
            return {
              ...shot,
              blockingIssue:
                "Screen order changed. Describe an exchange, explain a camera reversal or start a new scene.",
            };
        } else order = placed;
        inherited = false;
      } else if (
        !order &&
        (shot.faceToFace ??
          /\b(conversation|talks?|face[- ]to[- ]face)\b/i.test(shot.action))
      ) {
        order = [a.id, b.id];
        inherited = false;
      }
    }
    const { end, reverse, blockingIssue } = transition(
      screenTransition,
      order,
      visible,
    );
    if (!order) return blockingIssue ? { ...shot, blockingIssue } : shot;
    // Convert newly proposed static placement into the ID-based pair. Keep
    // movement, reasons and all other facts in the ordinary fact editor.
    const state = shot.state;
    const facts = state?.facts.filter(
      (f) =>
        !(
          screenAttribute.test(f.attribute.trim()) &&
          !f.change &&
          !f.reason &&
          (!f.start || screenSide(f.start)) &&
          visible.some((m) => canonical(m.name) === canonical(f.subject))
        ),
    );
    const changed = state && facts && facts.length !== state.facts.length;
    if (changed) converted = true;
    managed.add(i);
    const blocking: Blocking = {
      start: reverse ? reversed(order) : order,
      inherited: reverse ? false : inherited,
      end,
      reverse,
    };
    order = followingOrder(blocking);
    return {
      ...shot,
      blocking,
      blockingIssue,
      state: changed ? { ...state, facts } : state,
    };
  });
  if (!converted) return planned;
  const checks = checkContinuity(planned);
  return planned.map((shot, i) => {
    const state = shot.state;
    if (!managed.has(i) || !state || state.applied === checks[i].text)
      return shot;
    const applied = checks[i].text;
    return {
      ...shot,
      prompt: withContinuity(shot.prompt, applied, state.applied),
      state: { ...state, applied },
    };
  });
}
