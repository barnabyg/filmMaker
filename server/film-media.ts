import type { PinnedImage } from "../shared/film-media.ts";
import type { StudioImages } from "../shared/studio-images.ts";
import { importImage } from "./assets.ts";
import { InputError } from "./http.ts";
import { readMedia } from "./studio-media.ts";

export async function pinImages(
  projectId: string,
  images: StudioImages,
  origin: "setting" | "portrait" = "portrait",
  previous: PinnedImage[] = [],
  retain?: unknown,
): Promise<PinnedImage[]> {
  const pins: PinnedImage[] = [];
  for (const item of images.items) {
    if (item.removed) continue;
    const version = item.versions.at(-1);
    if (!version) throw new InputError("Missing studio image version.");
    const { media, revisionId, description } = version;
    const existing = previous.find(
      (p) => p.studioId === item.id && p.revisionId === revisionId,
    );
    if (existing) {
      pins.push(existing);
      continue;
    }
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
  if (Array.isArray(retain))
    for (const p of previous) {
      if (
        retain.includes(p.id) &&
        !pins.some((next) => next.studioId === p.studioId)
      )
        pins.push(p);
    }
  return pins;
}
