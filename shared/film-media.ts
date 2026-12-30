import type { ImageAsset } from "./opening.ts";

export interface PinnedImage extends ImageAsset {
  studioId: string;
  revisionId: string;
  description: string;
}
