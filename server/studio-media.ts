import { createHash } from "node:crypto";
import type { StudioMedia } from "../shared/studio-media.ts";
import { db } from "./store.ts";
import { InputError } from "./http.ts";

db.exec(
  "CREATE TABLE IF NOT EXISTS studio_media(sha256 TEXT PRIMARY KEY, media_type TEXT NOT NULL, bytes BLOB NOT NULL)",
);

export function storeMedia(
  filename: string,
  mediaType: string,
  bytes: Uint8Array,
): StudioMedia {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  db.prepare(
    "INSERT INTO studio_media VALUES(?,?,?) ON CONFLICT(sha256) DO NOTHING",
  ).run(sha256, mediaType, bytes);
  return { filename, mediaType, size: bytes.length, sha256 };
}

export function studioMedia(sha256: string, missing?: InputError) {
  const row = db
    .prepare("SELECT media_type,bytes FROM studio_media WHERE sha256=?")
    .get(sha256);
  if (!row || !(row.bytes instanceof Uint8Array))
    throw missing ?? new InputError("Studio media unavailable.");
  return { mediaType: String(row.media_type), bytes: row.bytes };
}
export function readMedia(sha256: string) {
  return studioMedia(sha256).bytes;
}
