import { h3Profile } from "./h3.ts";
import { openingProfile, textProfile } from "./types.ts";

export const nativePresets = [
  "default",
  "wide",
  "wide-large",
  "portrait",
  "portrait-large",
  "square",
  "square-large",
] as const;
export type NativePreset = (typeof nativePresets)[number];

export type FilmPreset = Exclude<NativePreset, "default">;

export type H3Resolution =
  | { mode: "target"; megapixels: number }
  | { mode: "custom"; width: number; height: number };

export const h3SizeMessage =
  "Choose an H3 resolution between 32 and 4096 pixels per side.";

export function validH3Side(n: number) {
  return Number.isInteger(n) && n >= 32 && n <= 4096;
}

export function h3SizeTarget(resolution?: H3Resolution) {
  return {
    field:
      resolution?.mode === "custom" && validH3Side(resolution.width)
        ? "export-height"
        : "export-width",
  };
}

export function h3Size(preset: FilmPreset, resolution: H3Resolution) {
  const align = (n: number) => Math.round(n / 32) * 32;
  if (resolution.mode === "custom") {
    const { width, height } = resolution;
    if (!validH3Side(width) || !validH3Side(height)) return;
    return { width: align(width), height: align(height) };
  }
  const mp = resolution.megapixels;
  if (!Number.isFinite(mp) || mp <= 0) return;
  const ratio = preset.startsWith("square") ? 1 : 16 / 9;
  const long = align(Math.sqrt(mp * 1_000_000 * ratio));
  const short = align(Math.sqrt((mp * 1_000_000) / ratio));
  if (long > 4096 || short < 32) return;
  return preset.startsWith("portrait")
    ? { width: short, height: long }
    : { width: long, height: short };
}

// Both axes must fit a 32 px grid for H3 and a 16 px grid for Wan.
const sizes = [
  { model: textProfile, wide: 512, large: 1280, square: 384 },
  { model: openingProfile, wide: 768, large: 1280, square: 480 },
  { model: h3Profile, wide: 512, large: 1024, square: 480 },
];

export function nativeSize(profile: string, preset: NativePreset = "default") {
  const { model, wide, large, square } =
    sizes.find((entry) => entry.model.id === profile) ?? sizes[0];
  const { width, height } = model.settings;
  switch (preset) {
    case "default":
      return { width, height };
    case "wide":
      return { width: wide, height: (wide * 9) / 16 };
    case "wide-large":
      return { width: large, height: (large * 9) / 16 };
    case "portrait":
      return { width: (wide * 9) / 16, height: wide };
    case "portrait-large":
      return { width: (large * 9) / 16, height: large };
    case "square":
      return { width: square, height: square };
    case "square-large":
      return { width: 640, height: 640 };
  }
}
