import { eyeline, type EyelineShot } from "./eyeline.ts";
import { applyBlocking } from "./blocking.ts";
import { h3Profile, pictureLabel } from "./h3.ts";
import type { Binding } from "./production.ts";
import { canonical, visibleIdentities } from "./identity.ts";
import type { Fact } from "./continuity.ts";
import type {
  CastMember,
  Shot,
  ShotCastMember,
  Storyboard,
} from "./storyboard.ts";

// Source locked inputs from the prior storyboard. Submitted snapshots are never trusted.
export function freezeCast(
  previous: Storyboard,
  shot: Shot,
  cast: CastMember[],
) {
  if (!shot.locked) return;
  const before = previous.shots.find((s) => s.id === shot.id && s.locked);
  if (!before) return;
  const snapshot = [...(before.frozenCast ?? [])];
  for (const old of previous.cast ?? []) {
    const next = cast.find((m) => m.id === old.id);
    if (
      !old.character ||
      !next?.character ||
      old.character.id !== next.character.id ||
      old.character.pinId === next.character.pinId ||
      snapshot.some((m) => m.id === old.id)
    )
      continue;
    if (
      before.cast?.some((l) => l.memberId === old.id) ||
      previous.brief.performances?.some(
        (p) => p.shotId === shot.id && p.memberId === old.id,
      )
    )
      snapshot.push(old);
  }
  return snapshot.length ? snapshot : undefined;
}

export function shotMembers(
  members: CastMember[],
  shot: { locked?: boolean; frozenCast?: CastMember[] },
) {
  return shot.locked && shot.frozenCast
    ? members.map((m) => shot.frozenCast?.find((f) => f.id === m.id) ?? m)
    : members;
}

export function castIdentityIssue(
  shot: Shot,
  members: CastMember[],
  conditions: Fact[],
) {
  if (!shot.cast?.length) return;
  members = shotMembers(members, shot);
  for (const identity of visibleIdentities(conditions)) {
    const member = members.find(
      (m) => castNameKey(m.name) === castNameKey(identity.subject),
    );
    if (!member || !shot.cast.some((link) => link.memberId === member.id))
      continue;
    if (identity.kind !== "person")
      return `Give ${member.name} a person identity or use a different subject name.`;
    if (!member.appearance.trim()) continue;
    const fixed = canonical(member.appearance);
    if (
      canonical(identity.appearance) !== fixed ||
      conditions.some(
        (f) =>
          f.identity &&
          canonical(f.subject) === identity.id &&
          (f.change || canonical(f.end) !== fixed),
      )
    )
      return `Keep ${member.name}’s fixed appearance “${member.appearance}”. Record costume changes separately.`;
  }
}

export function castDetails(member: CastMember, link: ShotCastMember) {
  return {
    appearance: member.appearance,
    costume: link.costume || member.costume,
    portraitId: link.textOnly
      ? undefined
      : (link.portraitId ?? member.defaultPortraitId),
  };
}

export interface CastInput {
  memberId: string;
  name: string;
  appearance: string;
  costume: string;
  action?: string;
  position?: string;
  portraitId?: string;
  picture?: number;
  generatedPortrait?: boolean;
  principal?: boolean;
}

export function resolveCast(
  members: CastMember[],
  shot: EyelineShot &
    Pick<Shot, "portraitFirst" | "settingIndex"> & {
      locked?: boolean;
      frozenCast?: CastMember[];
    },
  profile: string,
  references: Binding[],
) {
  if (!shot.cast?.length)
    return references.some((r) => r.role === "Character")
      ? { references, castError: "Choose portraits through Visible cast." }
      : { references };
  members = shotMembers(members, shot);
  const cast: CastInput[] = [];
  const characters = references.filter((r) => r.role === "Character");
  const setting = references.find((r) => r.role === "Setting");
  if (setting && members.some((m) => m.portraitIds.includes(setting.imageId)))
    return {
      references,
      castError:
        "A Cast portrait cannot be a Setting. Choose a location or prop instead.",
    };
  for (const link of shot.cast) {
    const member = members.find((m) => m.id === link.memberId);
    if (!member) return { references, castError: "Choose a person in Cast." };
    const { appearance, costume, portraitId } = castDetails(member, link);
    const person: CastInput = {
      memberId: member.id,
      ...(link.principal && { principal: true }),
      name: shot.locked ? (link.lockedName ?? member.name) : member.name,
      appearance,
      costume,
      action: link.action ?? "",
      position: link.position ?? "",
    };
    cast.push(person);
    if (!portraitId) continue;
    if (!member.portraitIds.includes(portraitId))
      return {
        references,
        castError: `Choose a linked portrait of ${member.name}.`,
      };
    if (profile !== h3Profile.id)
      return {
        references,
        castError:
          shot.cast.length > 1
            ? `Wan cannot use ${member.name} as a separate portrait. It cannot combine portraits. For a shared Wan opening image, supply a still showing everyone and tick Text only for all. For H3, choose up to two portraits and tick Text only for the others.`
            : `Wan cannot use ${member.name} as a separate portrait. Choose H3 or mark ${member.name} as text only. For a shared view, supply a Wan opening image.`,
      };
    if (
      member.character?.portraits.some(
        (p) => p.id === portraitId && p.generated,
      )
    )
      person.generatedPortrait = true;
    person.portraitId = portraitId;
  }
  const portraits = cast.flatMap((p) => (p.portraitId ? [p.portraitId] : []));
  if (portraits.length > 2)
    return {
      references,
      castError:
        "H3 accepts up to two portraits per shot. Tick Text only for the other people.",
    };
  if (new Set(portraits).size !== portraits.length)
    return {
      references,
      castError:
        "Choose a different portrait for each visible person or tick Text only.",
    };
  if (
    characters.length &&
    (characters.length !== portraits.length ||
      portraits.some((id) => !characters.some((r) => r.imageId === id)))
  )
    return {
      references,
      castError: "Choose matching portraits through Visible cast.",
    };
  const derivedPortrait = !characters.length && portraits.length > 0;
  if (derivedPortrait) {
    const bindings: Binding[] = portraits.map((imageId) => ({
      role: "Character",
      imageId,
    }));
    references = [...bindings, ...references];
    if (setting) {
      references.splice(references.indexOf(setting), 1);
      references.splice(
        shot.settingIndex ?? (shot.portraitFirst ? portraits.length : 0),
        0,
        setting,
      );
    }
  }
  for (const person of cast)
    if (person.portraitId)
      person.picture = references.findIndex(
        (r) => r.role === "Character" && r.imageId === person.portraitId,
      );
  if (profile === h3Profile.id && shot.blocking) {
    applyBlocking(shot.blocking, cast);
    for (const person of cast) {
      const gaze = eyeline(shot, person.memberId);
      if (gaze)
        person.action = [person.action, `looks ${gaze} in frame`]
          .filter(Boolean)
          .join(", ");
    }
  }
  return { references, cast, derivedPortrait };
}

export function castPrompt(prompt: string, cast?: CastInput[]) {
  // The compiled H3 labels already describe a generated portrait. Append
  // only additional blocking, appearance or costume instructions for it.
  cast = cast?.filter(
    (p) =>
      !p.generatedPortrait ||
      p.appearance ||
      p.costume ||
      p.action ||
      p.position ||
      p.principal,
  );
  if (!cast?.length) return prompt;
  const directions = cast
    .map((p) =>
      [
        p.name,
        p.picture === undefined
          ? ""
          : `<Subject ${p.picture + 1}> in ${pictureLabel(p.picture)}`,
        p.principal ? "principal person" : "",
        p.appearance,
        p.costume ? `costume at the start of the shot: ${p.costume}` : "",
        p.position,
        p.action,
      ]
        .filter(Boolean)
        .join(", "),
    )
    .join(". ");
  const sound = prompt.indexOf("\n\noverall_soundscape:");
  const end = sound < 0 ? prompt.length : sound;
  return `${prompt.slice(0, end)}\n${directions}.${prompt.slice(end)}`;
}

export function castNameKey(name: string) {
  return canonical(name.normalize("NFKC").replace(/\s+/gu, " "));
}

export function castIssue(cast: CastMember[]) {
  const ids = new Set<string>(),
    names = new Set<string>();
  for (const m of cast) {
    if (!/^[\w-]{1,64}$/.test(m.id) || ids.has(m.id))
      return "Cast IDs must be valid and unique.";
    ids.add(m.id);
    const name = castNameKey(m.name);
    if (!name) return "Enter a cast member name.";
    if (names.has(name))
      return "This name is already in the Cast. Choose a different name.";
    names.add(name);
    if (
      m.voice !== undefined &&
      (!Number.isSafeInteger(m.voice) || m.voice < 1)
    )
      return "Choose a positive whole voice number.";
    const portraits = new Set(m.portraitIds);
    if (portraits.size !== m.portraitIds.length)
      return "Link each portrait only once per person.";
    if (
      m.defaultPortraitId !== undefined &&
      !portraits.has(m.defaultPortraitId)
    )
      return "Choose a linked portrait as the default.";
  }
}
export function uniqueCastName(cast: CastMember[], base: string) {
  const names = new Set(cast.map((m) => castNameKey(m.name)));
  let name = base;
  for (let i = 2; names.has(castNameKey(name)); i++) name = `${base} ${i}`;
  return name;
}
