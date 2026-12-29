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
  return prompt.replace(
    /<(Picture|Subject) ([12])>/g,
    (_, label: string, slot: string) => `<${label} ${slot === "1" ? 2 : 1}>`,
  );
}
export function pictureValidation(
  pictures: PictureAssignment[],
  prompt: string,
) {
  if (
    !pictures.length ||
    pictures.length > 2 ||
    pictures.some((p) => !p.imageId) ||
    new Set(pictures.map((p) => p.role)).size !== pictures.length
  )
    return {
      field: "reference-Character",
      message: "Choose a character image or a setting image, or one of each.",
    };
  if (pictures[0].imageId === pictures[1]?.imageId)
    return {
      field: "reference-Setting",
      message: "Choose a different image for the character and setting.",
    };
  for (const match of prompt.matchAll(/<picture\b[^>]*>/gi)) {
    if (!pictures.some((_, index) => pictureLabel(index) === match[0]))
      return {
        field: "prompt",
        message: `Replace ${match[0]} with ${pictures.map((_, i) => pictureLabel(i)).join(" or ")}.`,
      };
  }
}
export function pictureIssue(pictures: PictureAssignment[], prompt: string) {
  return pictureValidation(pictures, prompt)?.message ?? "";
}
