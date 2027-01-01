import type { FilmSetting } from "./film-settings.ts";
import type { CharacterPin } from "./character-pin.ts";
import type { VoiceReference } from "./voice-reference.ts";
import type { FilmPreset, H3Resolution } from "./native.ts";
import type { Fact } from "./continuity.ts";
import type { ProductionSettings, ReferenceCard } from "./production.ts";
import { h3Profile, h3SettingsForDuration, h3TakeFrames } from "./h3.ts";
import { openingProfile } from "./opening.ts";
import { textProfile } from "./types.ts";
export const shotFields = {
  prompt: "Render prompt",
  framing: "Framing",
  action: "Action",
  subjects: "Subjects",
  startState: "Opening state",
  endState: "Closing state",
  sound: "Sound",
  continuity: "Continuity intent",
  dialogue: "Shot dialogue",
} as const;
export const views = ["person", "detail", "scene"] as const;
export interface Staging {
  view: (typeof views)[number];
  window?: { start: number; end: number };
}
export function takeTiming(
  profile: string,
  duration: number,
  fullTakes = false,
) {
  if (fullTakes) {
    if (profile === h3Profile.id)
      return { ...h3Profile.settings, frames: h3TakeFrames(duration) };
    duration = 5;
  }
  return profile === h3Profile.id
    ? h3SettingsForDuration(duration)
    : profile === openingProfile.id
      ? openingProfile.settings
      : { ...textProfile.settings, frames: duration <= 17 / 16 ? 17 : 81 };
}
export interface ShotCastMember {
  lockedName?: string;
  memberId: string;
  portraitId?: string;
  action?: string;
  position?: string;
  costume?: string;
  principal?: boolean;
  textOnly?: boolean;
}
export type Shot = Record<keyof typeof shotFields, string> & {
  blockingIssue?: string;
  newScene?: boolean;
  faceToFace?: boolean;
  blocking?: {
    start: [string, string];
    end?: [string, string];
    reverse?: { scope: "scene" | "shot"; reason: string };
    inherited: boolean;
  };
  manualPrompt?: { text: string; source: string; managedCast?: string };
  frozenCast?: CastMember[];
  cast?: ShotCastMember[];
  portraitFirst?: boolean;
  settingId?: string;
  viewId?: string | null;
  lockedSetting?: FilmSetting;
  settingIndex?: number;
  staging?: Staging;
  state?: {
    facts: Fact[];
    applied: string;
    preserve?: boolean;
    conceal?: string;
  };
  id: string;
  profile: string;
  openingImageId?: string;
  loraStrength?: number | null;
  continuation?: { shotId: string; takeId?: string; frame: number | "cut-end" };
  duration: number;
  locked: boolean;
  scene?: string;
  inputs?: ProductionSettings;
};
export interface Performance {
  memberId?: string;
  text: string;
  speaker: string;
  language: string;
  offScreen: boolean;
  voice: number;
  start: number;
  end: number;
  shotId: string;
}
export type UntimedPerformance = Omit<Performance, "start" | "end"> & {
  untimed: true;
};
export interface Brief {
  performances?: (Performance | UntimedPerformance)[];
  scenario: string;
  runtime: number;
  runtimeEdited?: boolean;
  style: string;
}
export interface CastMember {
  portraitOverride?: boolean;
  voiceOverride?: boolean;
  character?: CharacterPin;
  id: string;
  name: string;
  appearance: string;
  costume: string;
  voice?: number;
  voiceReference?: VoiceReference;
  portraitIds: string[];
  defaultPortraitId?: string;
}
export interface Storyboard {
  filmSettings?: FilmSetting[];
  /** Absent on projects with fixed editorial intervals. */
  fullTakes?: boolean;
  cast?: CastMember[];
  filmPreset?: FilmPreset;
  h3Resolution?: H3Resolution;
  revision: number;
  brief: Brief;
  defaults?: ProductionSettings;
  scenes?: Record<string, ProductionSettings>;
  planningImageIds?: string[];
  removedImageIds?: string[];
  allowImageGeneration?: boolean;
  library?: Record<string, ReferenceCard>;
  shots: Shot[];
}
export function blankStoryboard(): Storyboard {
  return {
    revision: 0,
    brief: { scenario: "", runtime: 20, style: "" },
    shots: [],
  };
}
export function blankShot(): Shot {
  return {
    id: crypto.randomUUID(),
    profile: "",
    duration: 1,
    locked: false,
    prompt: "",
    framing: "",
    action: "",
    subjects: "",
    startState: "",
    endState: "",
    sound: "",
    continuity: "",
    dialogue: "",
  };
}
export const planningProfiles = [
  {
    id: textProfile.id,
    name: textProfile.name,
    min: 1 / textProfile.settings.fps,
    max: 5,
    fps: textProfile.settings.fps,
  },
  {
    id: openingProfile.id,
    name: openingProfile.name,
    min: 1 / openingProfile.settings.fps,
    max: 5,
    fps: openingProfile.settings.fps,
  },
  {
    id: h3Profile.id,
    name: h3Profile.name,
    min: h3Profile.minCutSeconds,
    max: h3Profile.maxCutSeconds,
    fps: h3Profile.settings.fps,
  },
];
export type InputScope = "shot" | "scene" | "project";
export type CheckTarget = {
  field: string;
  shotId?: string;
  scope?: InputScope;
  assetId?: string;
  scene?: string;
};
export function shotValidation(shot: Shot, exportFrames?: number) {
  if (exportFrames !== undefined && exportFrames < 1)
    return {
      field: "duration",
      message: "Duration is less than one export frame.",
    };
  const profile = planningProfiles.find((p) => p.id === shot.profile);
  if (!profile)
    return { field: "profile", message: "Unknown planning workflow" };
  if (
    !(shot.duration >= profile.min && shot.duration <= profile.max) ||
    (profile.fps && !Number.isInteger(shot.duration * profile.fps))
  ) {
    return {
      field: "duration",
      message: `Duration must be ${profile.min}–${profile.max} s for ${profile.name}${profile.fps ? ` on a ${profile.fps} fps frame boundary` : ""}`,
    };
  }
  const prompt =
    shot.profile === h3Profile.id
      ? (shot.manualPrompt?.text ?? shot.prompt)
      : shot.prompt;
  if (!prompt.trim())
    return { field: "prompt", message: "Enter a render prompt" };
}
export function shotIssue(shot: Shot): string {
  return shotValidation(shot)?.message ?? "";
}
