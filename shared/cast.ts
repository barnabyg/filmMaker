import { canonical } from "./identity.ts";
import type { CastMember } from "./storyboard.ts";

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
