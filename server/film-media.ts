import type { PinnedImage } from "../shared/film-media.ts";
import type { StudioImages } from "../shared/studio-images.ts";
import { importImage } from "./assets.ts";
import { InputError } from "./http.ts";
import { readMedia } from "./studio-media.ts";

export async function pinImages(
  projectId: string,
  images: StudioImages,
  origin: "setting" | "portrait" = "portrait",
): Promise<PinnedImage[]> {
  const pins: PinnedImage[] = [];
  for (const item of images.items) {
    if (item.removed) continue;
    const version = item.versions.at(-1);
    if (!version) throw new InputError("Missing studio image version.");
    const { media, revisionId, description } = version;
    const asset = await importImage(
      projectId,
      media.filename,
      Buffer.from(readMedia(media.sha256)),
      undefined,
      undefined,
      origin,
    );
    pins.push({ ...asset, studioId: item.id, revisionId, description });
  }
  return pins;
}
