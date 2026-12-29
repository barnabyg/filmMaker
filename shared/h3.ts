import type { ImageAsset } from "./opening.ts";

export const h3Profile = {
  id: "h3-ref2va@1",
  name: "MiniMax H3 · Ref2VA",
  settings: { width: 640, height: 352, frames: 243, fps: 24 },
  maxVoices: 3,
  minCutSeconds: 4,
  maxCutSeconds: 15,
  cutLengths: [10, 15],
  roles: ["Character", "Setting"],
} as const;
export const voiceLimitMessage = `H3 accepts up to ${h3Profile.maxVoices} voice references.`;
// MiniMaxH3ReferenceToVideo accepts 17k + 5 frames. Stay within
// its trained range and round up so the planned performance fits.
export function h3TakeFrames(seconds: number) {
  return Math.max(
    124,
    Math.min(362, 5 + 17 * Math.ceil((seconds * 24 - 5) / 17)),
  );
}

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
export function swapPictureLabels(prompt: string, count = 2) {
  return prompt.replace(
    /<(Picture|Subject) ([123])>/g,
    (_, label: string, slot: string) =>
      `<${label} ${Number(slot) <= count ? count + 1 - Number(slot) : slot}>`,
  );
}
export function validH3Roles(roles: readonly string[]) {
  return (
    roles.length > 0 &&
    roles.every((role) => role === "Character" || role === "Setting") &&
    roles.filter((role) => role === "Character").length <= 2 &&
    roles.filter((role) => role === "Setting").length <= 1
  );
}
export function pictureValidation(
  pictures: PictureAssignment[],
  prompt: string,
) {
  if (!pictures.length || pictures.some((p) => !p.imageId))
    return {
      field: "reference-Character",
      message: "Choose a character image or a setting image.",
    };
  if (!validH3Roles(pictures.map((p) => p.role)))
    return {
      field: "references",
      message: "H3 accepts up to two Character images and one Setting.",
    };
  if (new Set(pictures.map((p) => p.imageId)).size !== pictures.length)
    return {
      field: pictures.some((p) => p.role === "Setting")
        ? "reference-Setting"
        : "reference-Character",
      message: "Choose a different image for each character and setting.",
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
