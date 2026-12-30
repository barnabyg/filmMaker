import { decodeOriginal, portableFilename } from "./studio-decode.ts";
import { randomUUID } from "node:crypto";
import {
  emptyImages,
  type StudioImages,
  type StudioImage,
} from "../shared/studio-images.ts";
import { storeMedia } from "./studio-media.ts";
import { InputError } from "./http.ts";
import { db } from "./store.ts";

async function upload(data: NonNullable<StudioImage["upload"]>) {
  const { filename, src } = data;
  if (
    typeof filename !== "string" ||
    !filename.trim() ||
    !portableFilename(filename) ||
    filename.length > 255 ||
    typeof src !== "string" ||
    !/^data:[^,]*;base64,/.test(src)
  )
    throw new InputError("Invalid image upload.");
  const bytes = Buffer.from(src.slice(src.indexOf(",") + 1), "base64");
  if (bytes.length > 32 * 1024 * 1024)
    throw new InputError("Image exceeds 32 MiB.");
  const mime = bytes
    .subarray(0, 8)
    .equals(Buffer.from("89504e470d0a1a0a", "hex"))
    ? "image/png"
    : bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex"))
      ? "image/jpeg"
      : null;
  if (!mime) throw new InputError("Choose a PNG or JPEG image.");
  try {
    await decodeOriginal({ filename, mediaType: mime }, bytes);
  } catch {
    throw new InputError(
      "Could not decode " + filename + ". Choose a valid PNG or JPEG image.",
    );
  }
  return () => storeMedia(filename, mime, bytes);
}

export async function prepareImages(input: unknown) {
  const uploads = new Map<StudioImage, Awaited<ReturnType<typeof upload>>>();
  if (
    input &&
    typeof input === "object" &&
    "items" in input &&
    Array.isArray(input.items)
  ) {
    for (const item of input.items)
      if (item?.upload) uploads.set(item, await upload(item.upload));
  }
  return (parentId: string | null) => saveImages(parentId, input, uploads);
}
function saveImages(
  parentId: string | null,
  input: unknown,
  uploads: Map<StudioImage, Awaited<ReturnType<typeof upload>>>,
): StudioImages {
  const row =
    parentId &&
    db
      .prepare("SELECT details FROM studio_revisions WHERE revision_id=?")
      .get(parentId);
  const previous: StudioImages =
    (row && JSON.parse(String(row.details)).images) ?? emptyImages();
  if (input === undefined) return previous;
  if (
    !input ||
    typeof input !== "object" ||
    !("items" in input) ||
    !Array.isArray(input.items) ||
    !("defaultId" in input)
  )
    throw new InputError("Invalid images.");
  const known = new Map(previous.items.map((item) => [item.id, item]));
  const seen = new Set<string>();
  let defaultId: string | null = null;
  const items = input.items.map((draft: StudioImage): StudioImage => {
    if (
      !draft ||
      typeof draft.id !== "string" ||
      seen.has(draft.id) ||
      typeof draft.description !== "string" ||
      !draft.description.trim() ||
      draft.description.length > 4000 ||
      typeof draft.removed !== "boolean"
    )
      throw new InputError(
        "Give each image a description (1–4000 characters).",
      );
    seen.add(draft.id);
    const current = known.get(draft.id);
    known.delete(draft.id);
    const id = current?.id ?? randomUUID();
    if (input.defaultId === draft.id && !draft.removed) defaultId = id;
    const description = draft.description.trim();
    const versions = [...(current?.versions ?? [])];
    const last = versions.at(-1);
    const source = draft.restore
      ? versions.find((v) => v.revisionId === draft.restore)
      : last;
    const media = draft.upload ? uploads.get(draft)?.() : source?.media;
    if (!media) throw new InputError("Missing original image.");
    if (
      draft.upload ||
      draft.restore ||
      description !== last?.description ||
      draft.removed !== current?.removed
    )
      versions.push({
        media,
        description,
        revisionId: randomUUID(),
        parentId: last?.revisionId ?? null,
      });
    return { id, description, versions, removed: draft.removed };
  });
  if (known.size || (!defaultId && input.defaultId !== null))
    throw new InputError("Choose a surviving image or clear the default.");
  if (
    JSON.stringify(items) === JSON.stringify(previous.items) &&
    defaultId === previous.defaultId
  )
    return previous;
  return {
    items,
    defaultId,
    revisionId: randomUUID(),
    parentId: previous.revisionId,
  };
}
