import type { ImageAsset } from "./opening.ts";

export const h3Profile = {
  id: "h3-ref2va@1",
  name: "MiniMax H3 · Ref2VA",
  settings: { width: 640, height: 352, frames: 243, fps: 24 },
  minCutSeconds: 4,
  maxCutSeconds: 15,
  cutLengths: [10, 15],
  roles: ["Character", "Setting"],
} as const;
export function h3SettingsForDuration(seconds: number) {
  if (
    !Number.isFinite(seconds) ||
    seconds < h3Profile.minCutSeconds ||
    seconds > h3Profile.maxCutSeconds ||
    !Number.isInteger(seconds * h3Profile.settings.fps)
  )
    throw Error(
      "Choose an H3 cut from 4–15 seconds on a 24 fps frame boundary.",
    );
  return { ...h3Profile.settings, frames: seconds <= 10 ? 243 : 362 };
}
export type ReferenceRole = (typeof h3Profile.roles)[number];
export interface PictureAssignment {
  role: ReferenceRole;
  imageId: string;
}
export interface TakeReference {
  role: ReferenceRole;
  image: ImageAsset;
}
export function pictureLabel(index: number) {
  return `<Picture ${index + 1}>`;
}
export function swapPictureLabels(prompt: string) {
  return prompt.replace(/<Picture ([12])>/g, (_, slot: string) =>
    pictureLabel(slot === "1" ? 1 : 0),
  );
}
export function pictureValidation(
  pictures: PictureAssignment[],
  prompt: string,
) {
  const missing = h3Profile.roles.find(
    (role) => !pictures.some((p) => p.role === role && p.imageId),
  );
  if (missing || pictures.length !== 2)
    return {
      field: missing ? `reference-${missing}` : "references",
      message: "Choose a character image and a setting image.",
    };
  if (pictures[0].imageId === pictures[1].imageId)
    return {
      field: "reference-Setting",
      message: "Choose a different image for the character and setting.",
    };
  for (const match of prompt.matchAll(/<picture\b[^>]*>/gi)) {
    if (!pictures.some((_, index) => pictureLabel(index) === match[0]))
      return {
        field: "prompt",
        message: `Replace ${match[0]} with <Picture 1> or <Picture 2>.`,
      };
  }
}
export function pictureIssue(pictures: PictureAssignment[], prompt: string) {
  return pictureValidation(pictures, prompt)?.message ?? "";
}
