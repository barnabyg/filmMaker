import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { blankStoryboard } from "../shared/storyboard.ts";
import { h3Profile } from "../shared/h3.ts";
import type { Project } from "../shared/types.ts";
export const library = path.resolve(
  process.env.FILMMAKER_LIBRARY ?? "projects",
);
mkdirSync(library, { recursive: true });
// SQLite releases this exclusive lock on process exit, including a crash.
const ownership = new DatabaseSync(path.join(library, "studio-lock.sqlite"));
try {
  ownership.exec("BEGIN EXCLUSIVE");
} catch (error) {
  if ((error as { errcode?: number }).errcode !== 5) throw error;
  throw new Error(
    "Another filmMaker studio is using this library. Close it or choose a different FILMMAKER_LIBRARY.",
  );
}
process.once("exit", () => ownership.close());
export const db = new DatabaseSync(path.join(library, "library.sqlite"));
db.exec(
  "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,name TEXT NOT NULL)",
);
db.exec(
  "CREATE TABLE IF NOT EXISTS cuts(id INTEGER PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), status TEXT NOT NULL, record TEXT NOT NULL)",
);
db.exec(
  "CREATE TABLE IF NOT EXISTS storyboards(project_id TEXT PRIMARY KEY REFERENCES projects(id), revision INTEGER NOT NULL, content TEXT NOT NULL)",
);
export function projects(): Project[] {
  return db
    .prepare("SELECT id,name FROM projects ORDER BY rowid DESC")
    .all()
    .map((row) => ({ id: String(row.id), name: String(row.name) }));
}
export function createProject(name: string, fullTakes = false) {
  const project = { id: randomUUID(), name };
  const board = blankStoryboard();
  if (fullTakes) board.fullTakes = true;
  board.filmPreset = "wide";
  board.defaults = { profile: h3Profile.id };
  db.exec("BEGIN");
  try {
    db.prepare("INSERT INTO projects(id,name) VALUES(?,?)").run(
      project.id,
      name,
    );
    db.prepare(
      "INSERT INTO storyboards(project_id,revision,content) VALUES(?,?,?)",
    ).run(project.id, board.revision, JSON.stringify(board));
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return project;
}

// Keep deleted film URLs retired even when SQLite would reuse the highest rowid.
db.exec(
  "CREATE TABLE IF NOT EXISTS deleted_projects(id TEXT PRIMARY KEY, last_cut INTEGER, pending INTEGER NOT NULL)",
);
async function removeMedia(id: string) {
  if (!/^[\w-]+$/.test(id)) throw new Error("Invalid project folder");
  try {
    await rm(path.join(library, id), {
      recursive: true,
      force: true,
      maxRetries: 3,
    });
    db.prepare("UPDATE deleted_projects SET pending=0 WHERE id=?").run(id);
    return true;
  } catch (error) {
    console.error("Could not remove deleted project media", id, error);
    return false;
  }
}
for (const row of db
  .prepare("SELECT id FROM deleted_projects WHERE pending=1")
  .all())
  void removeMedia(String(row.id));

export async function deleteProject(id: string) {
  if (!db.prepare("SELECT 1 FROM projects WHERE id=?").get(id))
    return "missing";
  if (
    db
      .prepare(
        "SELECT 1 FROM cuts WHERE project_id=? AND status IN ('preparing','rendering','assembling')",
      )
      .get(id) ||
    db
      .prepare(
        "SELECT 1 FROM takes WHERE project_id=? AND json_extract(record,'$.status') IN ('waiting','queued','rendering')",
      )
      .get(id)
  )
    return "busy";

  // Commit the cleanup request with the catalogue changes so a restart can
  // finish an interrupted deletion without losing files on rollback.
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      "INSERT INTO deleted_projects SELECT ?, MAX(id), 1 FROM cuts WHERE project_id=?",
    ).run(id, id);
    for (const table of ["cuts", "takes", "storyboards", "image_assets"])
      db.prepare(`DELETE FROM ${table} WHERE project_id=?`).run(id);
    db.prepare("DELETE FROM projects WHERE id=?").run(id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return (await removeMedia(id)) ? "deleted" : "pending";
}
