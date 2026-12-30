import type { StudioMedia } from "./studio-media.ts";

export interface ImageVersion {
  revisionId: string;
  parentId: string | null;
  media: StudioMedia;
  description: string;
}

export interface StudioImage {
  id: string;
  versions: ImageVersion[];
  description: string;
  removed: boolean;
  upload?: { filename: string; src: string };
  restore?: string;
}

export interface StudioImages {
  revisionId: string | null;
  parentId: string | null;
  items: StudioImage[];
  defaultId: string | null;
}

export function emptyImages(): StudioImages {
  return { revisionId: null, parentId: null, items: [], defaultId: null };
}
