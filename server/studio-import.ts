import type { Character, Setting } from "../shared/studio-library.ts";
import type { IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from "@zip.js/zip.js";
import type { ArchiveEntry, ImportPreview } from "../shared/studio-archive.ts";
import { db } from "./store.ts";
import { InputError } from "./http.ts";
import { storeMedia } from "./studio-media.ts";
import {
  archiveLimits,
  validateManifest,
  validateHistory,
} from "./studio-manifest.ts";

const limit = archiveLimits.bytes;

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
      if (files.has(path)) throw new InputError("Duplicate ZIP member.");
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
        files.size >= archiveLimits.originals + 1 ||
        entry.uncompressedSize >
          (manifest
            ? archiveLimits.manifestBytes
            : archiveLimits.originalBytes) ||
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

type Change = ImportPreview["changes"][number];
type Revision = Character | Setting;

// Derive UUIDv8 identities from this exact entry, independent of ZIP timestamps
// and other selected entries. Reopening a backup recognises an existing copy.
function copyOf(entry: ArchiveEntry): ArchiveEntry {
  const seed = createHash("sha256").update(JSON.stringify(entry));
  const mapped = new Map<string, string>();
  return JSON.parse(
    JSON.stringify(entry, (key, value) => {
      if (
        !value ||
        ![
          "id",
          "currentRevisionId",
          "revisionId",
          "parentId",
          "defaultId",
        ].includes(key)
      )
        return value;
      const known = mapped.get(value);
      if (known) return known;
      const hex = seed.copy().update(value).digest("hex");
      const id = [
        hex.slice(0, 8),
        hex.slice(8, 12),
        `8${hex.slice(13, 16)}`,
        `a${hex.slice(17, 20)}`,
        hex.slice(20, 32),
      ].join("-");
      mapped.set(value, id);
      return id;
    }),
  );
}

function plan(entries: ArchiveEntry[]) {
  const names = new Map<string, Set<string>>();
  function register(kind: string, id: string, name: string) {
    const key = `${kind}:${name.trim().toLowerCase()}`;
    const ids = names.get(key) ?? new Set<string>();
    ids.add(id);
    names.set(key, ids);
    return ids;
  }
  for (const row of db
    .prepare(
      "SELECT id,kind,json_extract(details,'$.name') AS name FROM studio_entries JOIN studio_revisions ON current_revision=revision_id WHERE retired=0",
    )
    .iterate())
    register(String(row.kind), String(row.id), String(row.name));
  const current = entries.map((entry) => {
    const r = entry.revisions.find(
      (r) => r.revisionId === entry.currentRevisionId,
    );
    if (!r) throw new InputError("Missing current revision.");
    return { r, ids: register(entry.kind, entry.id, r.name) };
  });
  const lookup = db.prepare(
    "SELECT kind,current_revision,retired FROM studio_entries WHERE id=?",
  );
  const history = db.prepare(
    "SELECT revision_id,parent_id,details FROM studio_revisions WHERE entry_id=? ORDER BY rowid",
  );
  return entries.map((entry, i) => {
    const { id, kind, revisions, currentRevisionId } = entry;
    const { r, ids } = current[i];
    const change: Change = {
      id,
      kind,
      name: r.name,
      sameName: ids.size > 1,
      action: "Add",
    };
    const row = lookup.get(id);
    if (!row) return { change, pending: revisions };
    const copy = copyOf(entry);
    if (lookup.get(copy.id)) {
      const known = new Map(
        history.all(copy.id).map((row) => [row.revision_id, row]),
      );
      if (
        !copy.revisions.every(({ revisionId, parentId, id, ...details }) => {
          const stored = known.get(revisionId);
          return (
            stored &&
            stored.parent_id === parentId &&
            isDeepStrictEqual(JSON.parse(String(stored.details)), details)
          );
        })
      )
        throw new InputError("Existing copy has incompatible revisions.");
      change.action = "Skip";
      return { change, pending: [] };
    }
    const all = new Map<string, Revision>();
    for (const item of history.iterate(id)) {
      const revisionId = String(item.revision_id);
      all.set(revisionId, {
        ...JSON.parse(String(item.details)),
        id,
        revisionId,
        parentId: item.parent_id,
      });
    }
    const local = all.get(String(row.current_revision));
    if (!local) throw new InputError("Missing local revision.");
    change.local = {
      name: local.name,
      revision: local.revisionId,
      incoming: r.revisionId,
      fields: [...new Set([...Object.keys(r), ...Object.keys(local)])].filter(
        (key) =>
          !["id", "revisionId", "parentId"].includes(key) &&
          !isDeepStrictEqual(Reflect.get(r, key), Reflect.get(local, key)),
      ),
    };
    const pending: Revision[] = [];
    let compatible = row.kind === kind;
    for (const revision of revisions) {
      const known = all.get(revision.revisionId);
      if (known) {
        if (!isDeepStrictEqual(known, revision)) compatible = false;
      } else {
        pending.push(revision);
        all.set(revision.revisionId, revision);
      }
    }
    // A union must still export as one valid history, including nested identities.
    if (compatible)
      try {
        validateHistory([
          { id, currentRevisionId, revisions: [...all.values()] },
        ]);
      } catch (e) {
        if (!(e instanceof InputError)) throw e;
        compatible = false;
      }
    function ancestor(id: string, child: Revision) {
      let next = child.parentId;
      while (next) {
        if (next === id) return true;
        next = all.get(next)?.parentId ?? null;
      }
      return false;
    }
    if (!compatible) change.action = "Conflict";
    else if (row.retired) change.action = "Retired locally";
    else if (local.revisionId === r.revisionId)
      change.action = pending.length ? "Additional history" : "Skip";
    else if (ancestor(local.revisionId, r)) change.action = "Newer descendant";
    else if (ancestor(r.revisionId, local)) change.action = "Older ancestor";
    else change.action = "Divergent histories";
    return { change, pending };
  });
}

function commit(
  plans: ReturnType<typeof plan>,
  entries: ArchiveEntry[],
  choices: string | string[] | undefined,
) {
  if (
    choices !== undefined &&
    (typeof choices !== "string" || choices.length !== plans.length)
  )
    throw new InputError("Invalid import decisions.");
  const add = db.prepare(
    "INSERT INTO studio_revisions(entry_id,revision_id,parent_id,details) VALUES(?,?,?,?)",
  );
  const selected = entries.map((entry, i) =>
    choices?.[i] === "C" ? copyOf(entry) : entry,
  );
  if (choices?.includes("C")) checkOwnership(validateHistory(selected));
  const used = new Set<string>();
  plans.forEach(({ change, pending }, i) => {
    const code = choices?.[i] ?? "-";
    const entry = selected[i];
    const automatic = change.action === "Add" || change.action === "Skip";
    if (
      automatic
        ? code !== "-"
        : code !== "K" &&
          code !== "C" &&
          (code !== "A" || change.action === "Conflict")
    )
      throw new InputError("Resolve conflicts before importing.");
    if (change.action === "Skip" || code === "K") return;
    if (code === "C") pending = entry.revisions;
    for (const { id, revisionId, parentId, ...details } of pending) {
      add.run(id, revisionId, parentId, JSON.stringify(details));
      for (const image of details.images.items)
        for (const v of image.versions) used.add(v.media.sha256);
      if ("voice" in details && details.voice?.recording)
        used.add(details.voice.recording.sha256);
    }
    if (change.action === "Add" || code === "C")
      db.prepare(
        "INSERT INTO studio_entries(id,kind,current_revision) VALUES(?,?,?)",
      ).run(entry.id, entry.kind, entry.currentRevisionId);
    else
      db.prepare(
        "UPDATE studio_entries SET current_revision=?,retired=0 WHERE id=?",
      ).run(entry.currentRevisionId, entry.id);
  });
  return used;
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
        "SELECT id,current_revision,retired,(SELECT COUNT(*) FROM studio_revisions WHERE entry_id=id) AS versions FROM studio_entries ORDER BY id",
      )
      .iterate())
      hash.update(JSON.stringify(row));
    const token = hash.digest("hex");
    checkOwnership(owners);
    const plans = plan(entries);
    const changes = plans.map((p) => p.change);
    if (expected !== undefined) {
      if (req.socket.destroyed) throw new InputError("Import cancelled.");
      if (expected !== token)
        throw new InputError(
          "Archive or library changed. Preview the ZIP again.",
        );
      const used = commit(plans, entries, req.headers["x-studio-decisions"]);
      for (const { filename, mediaType, data, sha256 } of media)
        if (used.has(sha256)) storeMedia(filename, mediaType, data);
    }
    db.exec("COMMIT");
    return { token, changes, media: media.length, bytes };
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}
