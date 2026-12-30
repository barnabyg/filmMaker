import type { StudioImages } from "./studio-images.ts";
export interface StudioRevision {
  id: string;
  revisionId: string;
  parentId: string | null;
}

export interface CharacterDetails {
  name: string;
  appearance: string;
  costume: string;
  notes: string;
}

export type Character = StudioRevision &
  CharacterDetails & { images: StudioImages };
