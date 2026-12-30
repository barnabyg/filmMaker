import type { StudioImages } from "./studio-images.ts";
import type { StudioMedia } from "./studio-media.ts";
export interface StudioUse {
  projectId: string;
  selectionId: string;
  name: string;
  revisionId: string;
  images: string | null;
  voice?: string;
}

export interface StudioRevision {
  id: string;
  revisionId: string;
  parentId: string | null;
}

export interface StudioVoice extends StudioRevision {
  recording?: StudioMedia & { duration: number };
}

export interface CharacterDetails {
  voice?: StudioVoice;
  name: string;
  appearance: string;
  costume: string;
  notes: string;
}

export type Character = StudioRevision &
  CharacterDetails & { images: StudioImages };

export interface SettingDetails {
  name: string;
  layout: string;
  features: string;
  notes: string;
}

export type Setting = StudioRevision &
  SettingDetails & { images: StudioImages };
