import type { Character } from "../shared/studio-library.ts";
import type { IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from "@zip.js/zip.js";
import type { ArchiveEntry, ImportPreview } from "../shared/studio-archive.ts";
import { db } from "./store.ts";
import { InputError } from "./http.ts";
import { storeMedia } from "./studio-media.ts";
import { validateManifest } from "./studio-manifest.ts";

const MiB = 1024 * 1024;
const limit = 256 * MiB;

async function unpack(archive: Buffer) {
  const reader = new ZipReader(new Uint8ArrayReader(archive), {
    strictness: "strict",
    checkOverlappingEntry: true,
    checkSignature: true,
    useWebWorkers: false,
  });
  const files = new Map<string, Uint8Array>();
  let bytes = 0;
  let path = "ZIP";
  try {
    for await (const entry of reader.getEntriesGenerator()) {
      path = entry.filename;
      const manifest = path === "manifest.json";
      const mode = entry.externalFileAttributes >>> 28;
      if (
        entry.directory ||
        entry.symlink ||
        entry.encrypted ||
        (mode && mode !== 8) ||
        entry.externalFileAttributes & 0x400 ||
        !Buffer.from(entry.rawFilename).equals(Buffer.from(path)) ||
        (!manifest && !/^media\/[a-f0-9]{64}$/.test(path))
      )
        throw new InputError("Unsafe path, link or unsupported ZIP member.");
      bytes += entry.uncompressedSize;
      if (
        files.size >= 4097 ||
        entry.uncompressedSize > (manifest ? 16 : 32) * MiB ||
        bytes > limit
      )
        throw new InputError("ZIP exceeds import limits.");
      const data = await entry.getData(new Uint8ArrayWriter());
      if (data.length !== entry.uncompressedSize)
        throw new InputError("Incorrect expanded size.");
      files.set(path, data);
    }
  } catch (e) {
    const file =
      e instanceof Error && "filename" in e ? String(e.filename) : path;
    throw new InputError(
      file.slice(0, 128) +
        " — " +
        (e instanceof Error ? e.message : "Invalid ZIP."),
    );
  } finally {
    await reader.close();
  }
  const raw = files.get("manifest.json");
  if (!raw) throw new InputError("Missing manifest.json.");
  files.delete("manifest.json");
  const { entries, media, owners } = await validateManifest(raw, files);
  return { bytes, entries, media, owners };
}

// Nested identities live in the revision snapshots, outside the primary keys.
function checkOwnership(incoming: Map<string, string>) {
  function check(owner: string, id: string) {
    const claimed = incoming.get(id);
    if (claimed && claimed !== owner)
      throw new InputError(`Identity ${id} already belongs to ${owner}.`);
  }
  for (const row of db
    .prepare("SELECT entry_id,revision_id,details FROM studio_revisions")
    .iterate()) {
    const owner = String(row.entry_id);
    check(owner, owner);
    check(owner, String(row.revision_id));
    const { images, voice }: Character = JSON.parse(String(row.details));
    if (voice) {
      check(owner, voice.id);
      check(owner, voice.revisionId);
    }
    if (images.revisionId) check(owner, images.revisionId);
    for (const item of images.items) {
      check(owner, item.id);
      for (const version of item.versions) check(owner, version.revisionId);
    }
  }
}

function plan(entries: ArchiveEntry[]): ImportPreview["changes"] {
  const lookup = db.prepare(
    "SELECT kind,current_revision,retired FROM studio_entries WHERE id=?",
  );
  const history = db.prepare(
    "SELECT parent_id,details FROM studio_revisions WHERE entry_id=? AND revision_id=?",
  );
  return entries.map(({ kind, id, currentRevisionId, revisions }) => {
    const current = revisions.find((r) => r.revisionId === currentRevisionId);
    if (!current) throw new InputError(`Missing current revision for ${id}`);
    const local = lookup.get(id);
    const same =
      local &&
      local.kind === kind &&
      !local.retired &&
      local.current_revision === currentRevisionId &&
      revisions.every(({ revisionId, parentId, id, ...details }) => {
        const row = history.get(id, revisionId);
        return (
          row &&
          row.parent_id === parentId &&
          isDeepStrictEqual(JSON.parse(String(row.details)), details)
        );
      });
    return {
      kind,
      id,
      name: current.name,
      action: !local ? "Add" : same ? "Skip" : "Conflict",
    };
  });
}

function insert(entry: ArchiveEntry) {
  const add = db.prepare(
    "INSERT INTO studio_revisions(entry_id,revision_id,parent_id,details) VALUES(?,?,?,?)",
  );
  for (const { id, revisionId, parentId, ...details } of entry.revisions)
    add.run(id, revisionId, parentId, JSON.stringify(details));
  db.prepare(
    "INSERT INTO studio_entries(id,kind,current_revision) VALUES(?,?,?)",
  ).run(entry.id, entry.kind, entry.currentRevisionId);
}

// Bound memory across parallel requests as well as within a single archive.
let importing = false;
export async function importLibrary(
  req: IncomingMessage,
): Promise<ImportPreview> {
  if (importing)
    throw new InputError(
      "Another archive is being checked. Try again shortly.",
    );
  importing = true;
  try {
    return await processArchive(req);
  } finally {
    importing = false;
  }
}

async function processArchive(req: IncomingMessage): Promise<ImportPreview> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new InputError("Choose a ZIP up to 256 MiB.");
    chunks.push(chunk);
  }
  const archive = Buffer.concat(chunks);
  chunks.length = 0;
  const { bytes, entries, media, owners } = await unpack(archive);
  const hash = createHash("sha256").update(archive);
  const expected = req.headers["x-studio-preview"];
  db.exec(expected === undefined ? "BEGIN" : "BEGIN IMMEDIATE");
  try {
    for (const row of db
      .prepare(
        "SELECT id,current_revision,retired FROM studio_entries ORDER BY id",
      )
      .iterate())
      hash.update(JSON.stringify(row));
    const token = hash.digest("hex");
    checkOwnership(owners);
    const changes = plan(entries);
    if (expected !== undefined) {
      if (req.socket.destroyed) throw new InputError("Import cancelled.");
      if (expected !== token)
        throw new InputError(
          "Archive or library changed. Preview the ZIP again.",
        );
      if (changes.some((c) => c.action === "Conflict"))
        throw new InputError("Resolve conflicts before importing.");
      for (const { filename, mediaType, data } of media)
        storeMedia(filename, mediaType, data);
      entries.forEach((entry, i) => {
        if (changes[i].action === "Add") insert(entry);
      });
    }
    db.exec("COMMIT");
    return { token, changes, media: media.length, bytes };
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
