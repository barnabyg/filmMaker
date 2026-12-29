import { canonical, visibleIdentities } from "./identity.ts";
import type { Fact } from "./continuity.ts";
import type { CastMember, Shot, ShotCastMember } from "./storyboard.ts";

export function castIdentityIssue(
  shot: Shot,
  members: CastMember[],
  conditions: Fact[],
) {
  if (!shot.cast?.length) return;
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
    portraitId: link.portraitId ?? member.defaultPortraitId,
  };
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
