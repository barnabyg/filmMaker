import { screenSide, type Blocking } from "../shared/blocking.ts";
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

// Resolve once on the assembled proposal, after all prompt groups and repairs.
export function establishBlocking(shots: Shot[], cast: CastMember[] = []) {
  let order: Blocking["start"] | undefined;
  let converted = false;
  const planned = shots.map((shot) => {
    if (shot.newScene) order = undefined;
    if (shot.blocking) order = shot.blocking.start;
    if (shot.profile !== h3Profile.id) return shot;
    const visible = cast.filter((m) =>
      shot.cast?.some((l) => l.memberId === m.id),
    );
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
        order = undefined;
        return shot;
      }
      if (first || second) {
        order =
          first === "right" || second === "left" ? [b.id, a.id] : [a.id, b.id];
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
    if (!order || shot.locked || shot.state?.preserve || shot.manualPrompt)
      return shot;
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
    return {
      ...shot,
      blocking: shot.blocking ?? { start: order, inherited },
      state: changed ? { ...state, facts } : state,
    };
  });
  if (!converted) return planned;
  const checks = checkContinuity(planned);
  return planned.map((shot, i) => {
    const state = shot.state;
    if (shot === shots[i] || !state || state.applied === checks[i].text)
      return shot;
    const applied = checks[i].text;
    return {
      ...shot,
      prompt: withContinuity(shot.prompt, applied, state.applied),
      state: { ...state, applied },
    };
  });
}
