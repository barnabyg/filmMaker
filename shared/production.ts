import type { Shot, Storyboard } from "./storyboard.ts";
import { openingProfile, type TakeLora } from "./opening.ts";
import { textProfile } from "./types.ts";
export const categories = [
  "Character",
  "Costume",
  "Location",
  "Prop",
  "Style",
] as const;
export type Category = (typeof categories)[number];
export interface ReferenceCard {
  name: string;
  category: Category;
  details: string;
  scenes: Record<string, string>;
}
export const inputRoles = ["Opening image", "Character", "Setting"] as const;
export interface Binding {
  role: (typeof inputRoles)[number];
  imageId: string;
}
export interface ProductionSettings {
  profile?: string;
  references?: Binding[];
  loras?: TakeLora[];
}
export function effectiveInputs(board: Storyboard, shot: Shot) {
  const defaults = board.defaults ?? {};
  const scene = board.scenes?.[shot.scene || ""] ?? {};
  const profile =
    shot.profile || scene.profile || defaults.profile || textProfile.id;
  const opening = profile === openingProfile.id;
  const pair: TakeLora[] =
    opening && shot.loraStrength !== null
      ? openingProfile.loras.map((l) => ({
          ...l,
          profile,
          strength: shot.loraStrength ?? 1,
          triggers: "",
        }))
      : [];
  return {
    profile,
    references:
      shot.inputs?.references ??
      (shot.openingImageId
        ? [{ role: "Opening image" as const, imageId: shot.openingImageId }]
        : undefined) ??
      scene.references ??
      defaults.references ??
      [],
    loras:
      shot.inputs?.loras ??
      (shot.loraStrength !== undefined ? pair : undefined) ??
      scene.loras ??
      defaults.loras ??
      pair,
  };
}
