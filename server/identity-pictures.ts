import {
  canonical,
  quantityAttribute,
  visibleIdentities,
  type Identity,
} from "../shared/identity.ts";
import { h3Profile } from "../shared/h3.ts";
import type { Picture } from "./references.ts";
import type { Beat } from "./timed-plan.ts";
import { StoryboardError } from "./storyboard.ts";
import { checkConcealment } from "./staging.ts";
import { includesPhrase } from "./phrases.ts";

export const identityGuide = `For each recurring person, place and important physical object, add one static continuity attribute named exactly "person identity", "setting identity" or "prop identity". Use the same subject name as its other properties and pictures. Give short, concrete, stable visible features. For example a prop identity could be rectangular red lacquer with a brass clasp. One name means exactly ONE object. Use these tracks only in views where the subject is visible. Keep owner, location, costume, lid, length, power and other changing properties separate. Give interiors such as lining their own property only when first visible. Never include hidden contents in an identity. Never describe an upcoming action in a reference. The studio can combine the visible props with the background in a single Setting photograph. In the reveal give the actual newly visible contents in the setting details.\n`;

function objectText(prop: Identity) {
  const properties = prop.properties.filter(
    (p) =>
      canonical(p.attribute) !== "owner" && !quantityAttribute(p.attribute),
  );
  const state = properties.map((p) => `${p.attribute} ${p.start}`).join(", ");
  return [`One ${prop.subject}`, prop.appearance, state]
    .filter(Boolean)
    .join(", ");
}

// Only use the opening state. A planned change of hands must not regenerate
// the object or put an actor into a still life. Never look ahead for details.
export function identityPictures(
  identities: Identity[],
  input: Picture[],
  reveal: boolean,
  visible = "",
) {
  const props = identities
    .filter((x) => x.kind === "prop")
    .sort((a, b) => a.id.localeCompare(b.id));
  const background = identities.find((x) => x.kind === "setting");
  const result = input.map((p) => ({ ...p }));
  const portrait = result.find((p) => p.role === "Character");
  if (portrait) {
    const person = identities.find(
      (x) => x.kind === "person" && x.id === canonical(portrait.subject),
    );
    if (person) {
      const costume = person.properties.find((p) =>
        /^(costume|appearance)$/i.test(p.attribute),
      );
      portrait.details = [person.appearance, costume?.start]
        .filter(Boolean)
        .join(", ");
    }
  }
  const setting = result.find((p) => p.role === "Setting");
  // Retain a clue supplied for this view without copying it into a
  // later insert. Camera wording alone must not split a prop reference.
  const detail = setting?.details;
  const extra =
    background &&
    detail &&
    !includesPhrase(background.appearance, detail) &&
    !props.some(
      (p) =>
        includesPhrase(detail, p.subject) ||
        includesPhrase(setting.subject, p.subject),
    ) &&
    (!props.length ||
      visible
        .match(/[\p{L}\p{N}]{3,}/gu)
        ?.some(
          (word) =>
            !/^(?:the|with|from|and|into|for|over|near|its|his|her|their)$/i.test(
              word,
            ) &&
            includesPhrase(detail, word) &&
            !includesPhrase(background.appearance, word) &&
            !props.some((p) => includesPhrase(p.subject, word)),
        ))
      ? detail
      : "";
  if (!props.length) {
    if (
      setting &&
      background &&
      canonical(setting.subject) === background.id &&
      !reveal
    )
      setting.details = [background.appearance, extra]
        .filter(Boolean)
        .join(". ");
    return result;
  }
  const surface =
    background?.appearance ??
    (reveal ? "" : setting?.details.replace(/,?\s*no objects\.?$/i, ""));
  const composition: Picture = {
    role: "Setting",
    subject: props.map((p) => p.subject).join(" and "),
    details: [
      ...props.map(objectText),
      surface,
      reveal ? setting?.details : extra,
    ]
      .filter(Boolean)
      .join(". "),
    stillLife: true,
  };
  if (composition.subject.length > 255 || composition.details.length > 12000)
    throw new StoryboardError(
      "Shorten the visible prop names and setting details.",
    );
  if (setting) Object.assign(setting, composition);
  else result.push(composition);
  return result;
}

export function planIdentities(
  scenario: string,
  beats: Beat[],
  requireProps = false,
) {
  const surfaces = new Map<string, string>();
  for (const beat of beats) {
    planBeat(scenario, beat, requireProps, surfaces);
  }
}
function planBeat(
  scenario: string,
  beat: Beat,
  requireProps: boolean,
  surfaces: Map<string, string>,
) {
  if (!beat.pictures || beat.profile !== h3Profile.id) return;
  const identities = visibleIdentities(beat.conditions);
  if (requireProps || identities.length) {
    for (const fact of beat.conditions)
      if (
        /^(owner|lid|lining|length|power)$/i.test(fact.attribute) &&
        !identities.some(
          (x) => x.kind === "prop" && x.id === canonical(fact.subject),
        )
      )
        throw new StoryboardError(
          `Shot ${beat.shot}: include a static prop identity for ${fact.subject} alongside ${fact.attribute}.`,
        );
  }
  if (!identities.length) return;
  if (
    beat.visibility?.conceal &&
    identities.some(
      (x) =>
        x.kind === "prop" &&
        (x.properties.some((p) =>
          /^(lining|interior|contents)$/i.test(p.attribute),
        ) ||
          /\b(?:lining|contents|interior)\b/i.test(x.appearance)),
    )
  )
    throw new StoryboardError(
      `Shot ${beat.shot}: remove hidden details from the subject until the reveal.`,
    );
  // A close insert often names the handled prop in the Setting slot.
  // Use its opening state and the previously seen surface, never the
  // action or the result of the movement in the writer's insert.
  const requested = beat.pictures.find((p) => p.role === "Setting");
  const props = identities.filter((x) => x.kind === "prop");
  if (
    requested &&
    props.length &&
    beat.scene &&
    beat.moment?.kind !== "reveal" &&
    !identities.some((x) => x.kind === "setting")
  ) {
    const key = JSON.stringify([
      canonical(beat.scene),
      props.map((p) => p.id).sort(),
    ]);
    if (
      props.some(
        (p) =>
          includesPhrase(requested.subject, p.subject) ||
          includesPhrase(requested.details, p.subject),
      )
    ) {
      requested.details = surfaces.get(key) ?? "";
    } else surfaces.set(key, requested.details);
  }
  beat.pictures = identityPictures(
    identities,
    beat.pictures,
    beat.moment?.kind === "reveal",
    beat.visibility
      ? `${beat.visibility.mustShow} ${beat.visibility.mayShow}`
      : beat.action,
  );
  const setting = beat.pictures.find((p) => p.role === "Setting");
  if (beat.visibility) beat.visibility.still = setting?.details ?? "";
  checkConcealment(scenario, beat);
}
