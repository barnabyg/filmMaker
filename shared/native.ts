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
