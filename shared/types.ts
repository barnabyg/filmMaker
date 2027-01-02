import type { VoiceBinding } from "./voice-reference.ts";
import type { CastInput } from "./cast.ts";
import type { TakeReference } from "./h3.ts";
import type { ImageAsset, TakeLora } from "./opening.ts";
export { openingProfile } from "./opening.ts";
export interface Project {
  id: string;
  name: string;
}
export interface ProjectSummary extends Project {
  imageId?: string;
  takeId?: string;
  resume: "setup" | "storyboard" | "render" | "review";
  status: string;
}
export interface RenderSettings {
  width: number;
  height: number;
  frames: number;
  fps: number;
}
export interface Media {
  frames?: number;
  fps?: number;
  duration: number;
  width: number;
  height: number;
  streams: string[];
}
export interface ExportFrame {
  frame: number;
  fps: number;
}
export interface Continuation {
  shotId: string;
  takeId: string;
  frame: number;
  binding?: { pinnedTake: boolean; cutEnd?: ExportFrame };
}
export interface Take {
  voices?: VoiceBinding[];
  cast?: CastInput[];
  setting?: {
    id: string;
    revisionId: string;
    viewId?: string;
    description: string;
  };
  id: string;
  draftTakeId?: string;
  projectId: string;
  prompt: string;
  seed: number;
  profile: string;
  shotId?: string;
  continuation?: Continuation;
  references?: TakeReference[];
  openingImage?: ImageAsset;
  loras?: TakeLora[];
  settings: RenderSettings;
  status:
    | "waiting"
    | "blocked"
    | "cancelled"
    | "queued"
    | "rendering"
    | "ready"
    | "failed"
    | "review";
  error?: string;
  lastBackendUpdate?: number;
  renderStartedAt?: number;
  renderFinishedAt?: number;
  submission?: {
    backend: string;
    sentAt?: number;
    promptId?: string;
    output?: { filename: string; subfolder: string };
    stillOutput?: { filename: string; subfolder: string };
  };
  media?: Media;
}
export const textProfile = {
  id: "wan-text@1",
  name: "Wan 2.2 · Text to video",
  settings: { width: 480, height: 320, frames: 17, fps: 16 },
} as const;
