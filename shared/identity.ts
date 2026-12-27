import type { Fact } from "./continuity.ts";

export const identityVersion = "identity@4";
export const canonical = (name: string) => name.trim().toLowerCase();
export const quantityAttribute = (name: string) =>
  /^(?:count|quantity|number)$/i.test(name.trim());

export function identityKind(attribute: string) {
  switch (canonical(attribute)) {
    case "person identity":
      return "person";
    case "prop identity":
      return "prop";
    case "setting identity":
      return "setting";
  }
}

// Each subject has one durable identity. Its owner, position, costume and
// physical state remain ordinary editable facts with their own timelines.
export function visibleIdentities(conditions: Fact[]) {
  return conditions.flatMap(({ subject, attribute, start, identity }) => {
    if (!identity) return [];
    const kind = identityKind(attribute);
    if (!kind) return [];
    const id = canonical(subject);
    const properties = conditions.filter(
      (f) => canonical(f.subject) === id && !f.identity,
    );
    return [{ id, kind, subject, appearance: start, properties }];
  });
}
export type Identity = ReturnType<typeof visibleIdentities>[number];

export function identityProblem(
  conditions: Fact[],
  knownProps: Map<string, string>,
) {
  const seen = new Set<string>();
  for (const identity of visibleIdentities(conditions)) {
    const { id, subject, kind, appearance, properties } = identity;
    if (seen.has(id)) return `Give ${subject} only one identity.`;
    seen.add(id);
    if (kind !== "prop") continue;
    const key = canonical(appearance);
    const other = knownProps.get(key);
    if (other && other !== id)
      return `Keep one name for ${subject} and ${other} or give them distinct identifying details.`;
    knownProps.set(key, id);
    if (
      properties.some(
        (p) =>
          quantityAttribute(p.attribute) &&
          [p.start, p.end].some((v) => !/^(?:one|1|single)$/i.test(v)),
      )
    )
      return `Show only one ${subject}. Give distinct props different names.`;
  }
  return "";
}
