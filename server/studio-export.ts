import type { ServerResponse } from "node:http";
import { Writable } from "node:stream";
import { ZipWriter, TextReader, Uint8ArrayReader } from "@zip.js/zip.js";
import { createHash } from "node:crypto";
import { win32 } from "node:path";
import { studioMedia, readMedia } from "./studio-media.ts";
import type { StudioMedia } from "../shared/studio-media.ts";
import type { ArchiveEntry, StudioManifest } from "../shared/studio-archive.ts";
import { db } from "./store.ts";
import { archiveLimits } from "./studio-manifest.ts";
import { InputError } from "./http.ts";

function tooLarge(): never {
  throw new InputError(
    "Backup exceeds import limits. Select fewer entries and export separate ZIP files.",
  );
}

function snapshot({ scope, ids }: Record<string, unknown>): StudioManifest {
  let selected: Set<string> | undefined;
  if (scope === "selection") {
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.some((id) => typeof id !== "string")
    )
      throw new InputError("Choose entries to export.");
    selected = new Set(ids);
  } else if (scope !== "all" && scope !== "characters" && scope !== "settings")
    throw new InputError("Choose an export scope.");
  const history = db.prepare(
    "SELECT revision_id,parent_id,details FROM studio_revisions WHERE entry_id=? ORDER BY rowid",
  );
  const entries: ArchiveEntry[] = [];
  let detailsBytes = 0;
  for (const row of db
    .prepare(
      "SELECT id,kind,current_revision FROM studio_entries WHERE retired=0 AND kind IN ('character','setting') ORDER BY rowid",
    )
    .iterate()) {
    const id = String(row.id);
    if (
      selected
        ? !selected.delete(id)
        : scope !== "all" && scope !== `${row.kind}s`
    )
      continue;
    const revisions = [];
    for (const r of history.iterate(id)) {
      const details = String(r.details);
      detailsBytes += Buffer.byteLength(details);
      if (detailsBytes > archiveLimits.manifestBytes) tooLarge();
      revisions.push({
        ...JSON.parse(details),
        id,
        revisionId: r.revision_id,
        parentId: r.parent_id,
      });
    }
    entries.push({
      id,
      kind: row.kind === "character" ? "character" : "setting",
      currentRevisionId: String(row.current_revision),
      revisions,
    });
  }
  if (selected?.size)
    throw new InputError(
      "An entry is no longer available. Reload and select again.",
    );
  if (!entries.length) throw new InputError("No entries to export.");
  return { version: 1, entries };
}

// Validate before sending headers so a missing original produces a readable error.
// Re-read immutable media during streaming to keep only one original in memory.
function checkOriginals(manifest: StudioManifest) {
  const checked = new Map<string, StudioMedia>();
  function check(name: string, media: StudioMedia) {
    media.filename = win32.basename(media.filename);
    const { filename, sha256, size, mediaType } = media;
    const error = new InputError(
      `Cannot export “${name}”. Original “${filename}” is missing or damaged.`,
    );
    const previous = checked.get(sha256);
    if (previous) {
      if (previous.size !== size || previous.mediaType !== mediaType)
        throw error;
      return;
    }
    if (
      checked.size >= archiveLimits.originals ||
      size > archiveLimits.originalBytes
    )
      tooLarge();
    const original = studioMedia(sha256, error);
    if (
      original.mediaType !== mediaType ||
      original.bytes.length !== size ||
      createHash("sha256").update(original.bytes).digest("hex") !== sha256
    )
      throw error;
    checked.set(sha256, media);
  }
  for (const entry of manifest.entries) {
    for (const revision of entry.revisions) {
      for (const image of revision.images.items)
        for (const version of image.versions)
          check(revision.name, version.media);
      if ("voice" in revision && revision.voice?.recording)
        check(revision.name, revision.voice.recording);
    }
  }
  return checked;
}

export async function exportLibrary(
  res: ServerResponse,
  data: Record<string, unknown>,
) {
  const manifest = snapshot(data);
  const originals = checkOriginals(manifest);
  let nodes = 0;
  const json = JSON.stringify(manifest, (_, value) => {
    if (++nodes > archiveLimits.values) tooLarge();
    return value;
  });
  const manifestBytes = Buffer.byteLength(json);
  // Stored ZIP members have no compression expansion. Reserve 512 bytes
  // per pair of headers (names up to 70 bytes) and one for the directory trailer.
  let bytes = manifestBytes + 512 * (originals.size + 2);
  for (const original of originals.values()) bytes += original.size;
  if (
    manifestBytes > archiveLimits.manifestBytes ||
    bytes > archiveLimits.bytes
  )
    tooLarge();
  res.writeHead(200, {
    "content-type": "application/zip",
    "content-disposition": 'attachment; filename="studio-library.zip"',
    "cache-control": "no-store",
  });
  const zip = new ZipWriter(Writable.toWeb(res), {
    level: 0,
    useWebWorkers: false,
  });
  await zip.add("manifest.json", new TextReader(json));
  for (const sha of originals.keys())
    await zip.add(`media/${sha}`, new Uint8ArrayReader(readMedia(sha)));
  await zip.close();
}
