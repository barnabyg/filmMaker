import type { Storyboard } from "../shared/storyboard.ts";
import type { StudioUse } from "../shared/studio-library.ts";
import { prepareImages } from "./studio-images.ts";
import type { StudioImages } from "../shared/studio-images.ts";
import { prepareVoice } from "./studio-voices.ts";
import { randomUUID } from "node:crypto";
import type {
  Setting,
  SettingDetails,
  Character,
  StudioRevision,
  CharacterDetails,
} from "../shared/studio-library.ts";
import { db } from "./store.ts";
import { InputError } from "./http.ts";

db.exec(`
 CREATE TABLE IF NOT EXISTS studio_revisions(
  revision_id TEXT PRIMARY KEY,
  entry_id TEXT NOT NULL,
  parent_id TEXT,
  details TEXT NOT NULL,
  UNIQUE(entry_id,revision_id),
  FOREIGN KEY(entry_id,parent_id) REFERENCES studio_revisions(entry_id,revision_id)
 );
 CREATE TABLE IF NOT EXISTS studio_entries(
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  retired INTEGER NOT NULL DEFAULT 0,
  current_revision TEXT NOT NULL,
  FOREIGN KEY(id,current_revision) REFERENCES studio_revisions(entry_id,revision_id)
 );
`);

export function studioEntries<T extends { name: string }>(
  kind: string,
): (T & StudioRevision & { images: StudioImages })[] {
  return db
    .prepare(`SELECT id, revision_id, parent_id, details FROM studio_entries
 JOIN studio_revisions ON current_revision=revision_id WHERE kind=? AND retired=0 ORDER BY studio_entries.rowid`)
    .all(kind)
    .map((row) => ({
      ...JSON.parse(String(row.details)),
      id: row.id,
      revisionId: row.revision_id,
      parentId: row.parent_id,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function characters() {
  return studioEntries<CharacterDetails>("character");
}

export function detail(data: Record<string, unknown>, field: string) {
  const value = data[field] ?? "";
  if (typeof value !== "string" || value.length > 4000)
    throw new InputError(`Use up to 4000 characters for ${field}.`);
  return value.trim();
}

export async function saveCharacter(
  data: Record<string, unknown>,
): Promise<Character> {
  const name = typeof data.name === "string" ? data.name.trim() : "";
  if (!name || name.length > 200)
    throw new InputError("Enter a Character name (1–200 characters)");
  const details: CharacterDetails = {
    name,
    appearance: detail(data, "appearance"),
    costume: detail(data, "costume"),
    notes: detail(data, "notes"),
  };
  const voice = await prepareVoice(data.id, data.voiceChange);
  return saveEntry("character", data, details, () => {
    details.voice = voice();
  });
}

export async function saveEntry<T extends { name: string }>(
  kind: string,
  data: Record<string, unknown>,
  details: T,
  commitMedia?: () => void,
  candidateId?: string,
): Promise<T & StudioRevision & { images: StudioImages }> {
  const saveImages = await prepareImages(data.images);
  const id = data.id === undefined ? (candidateId ?? randomUUID()) : data.id,
    revisionId = randomUUID();
  const parentId = typeof data.revisionId === "string" ? data.revisionId : null;
  if (
    typeof id !== "string" ||
    (data.id !== undefined ? parentId === null : data.revisionId !== undefined)
  )
    throw new InputError("Invalid library identity or revision.");
  if (
    parentId !== null &&
    !db
      .prepare(
        "SELECT 1 FROM studio_entries WHERE id=? AND kind=? AND retired=0 AND current_revision=?",
      )
      .get(id, kind, parentId)
  )
    throw new InputError(
      "This entry has changed. Reload the library before editing.",
    );
  db.exec("BEGIN");
  try {
    const images = saveImages(parentId);
    commitMedia?.();
    db.prepare(
      "INSERT INTO studio_revisions(entry_id,revision_id,parent_id,details) VALUES(?,?,?,?)",
    ).run(id, revisionId, parentId, JSON.stringify({ ...details, images }));
    if (parentId !== null)
      db.prepare("UPDATE studio_entries SET current_revision=? WHERE id=?").run(
        revisionId,
        id,
      );
    else
      db.prepare(
        "INSERT INTO studio_entries(id,kind,current_revision) VALUES(?,?,?)",
      ).run(id, kind, revisionId);
    db.exec("COMMIT");
    return { ...details, id, revisionId, parentId, images };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
export function studioUsage(entryId: string) {
  const uses: StudioUse[] = [];
  for (const row of db
    .prepare(
      "SELECT id,name,content FROM projects JOIN storyboards ON projects.id=storyboards.project_id ORDER BY name",
    )
    .iterate()) {
    const board: Storyboard = JSON.parse(String(row.content));
    const project = { projectId: String(row.id), name: String(row.name) };
    const cast = board.cast ?? [];
    // Locked shots can retain a selection after the live Cast changes.
    const selections = cast.some((member) => member.character?.id === entryId)
      ? cast
      : board.shots
          .flatMap((shot) => shot.frozenCast ?? [])
          .filter((member) => member.character?.id === entryId)
          .slice(0, 1);
    for (const { id, character } of selections)
      if (character?.id === entryId)
        uses.push({
          ...project,
          selectionId: id,
          revisionId: character.revisionId,
          images: character.portraitRevisionId,
          voice: character.voice?.revisionId,
        });
    for (const { id, setting } of board.filmSettings ?? [])
      if (setting.id === entryId)
        uses.push({
          ...project,
          selectionId: id,
          revisionId: setting.revisionId,
          images: setting.viewRevisionId,
        });
  }
  return uses;
}

export function retireEntry(kind: string, id: string, revisionId: unknown) {
  if (
    typeof revisionId !== "string" ||
    !db
      .prepare(
        "UPDATE studio_entries SET retired=1 WHERE id=? AND kind=? AND current_revision=? AND retired=0",
      )
      .run(id, kind, revisionId).changes
  )
    throw new InputError(
      "This entry has changed. Reload the library before retiring it.",
    );
}

export function deleteEntry(kind: string, id: string, revisionId: unknown) {
  const label = kind === "setting" ? "Setting" : "Character";
  db.exec("BEGIN IMMEDIATE");
  try {
    if (studioUsage(id).length)
      throw new InputError(
        `A saved film uses this ${label}. Retire it instead.`,
      );
    if (
      typeof revisionId !== "string" ||
      !db
        .prepare(
          "DELETE FROM studio_entries WHERE id=? AND kind=? AND current_revision=? AND retired=0",
        )
        .run(id, kind, revisionId).changes
    )
      throw new InputError(
        `This ${label} has changed. Reload the library before deleting it.`,
      );
    db.prepare("DELETE FROM studio_revisions WHERE entry_id=?").run(id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function settings() {
  return studioEntries<SettingDetails>("setting");
}

export async function saveSetting(
  data: Record<string, unknown>,
): Promise<Setting> {
  const name = typeof data.name === "string" ? data.name.trim() : "";
  if (!name || name.length > 200)
    throw new InputError("Enter a Setting name (1–200 characters)");
  return saveEntry("setting", data, {
    name,
    layout: detail(data, "layout"),
    features: detail(data, "features"),
    notes: detail(data, "notes"),
  });
}
