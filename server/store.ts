import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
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
export function projects(): Project[] {
  return db
    .prepare("SELECT id,name FROM projects ORDER BY rowid DESC")
    .all()
    .map((row) => ({ id: String(row.id), name: String(row.name) }));
}
export function createProject(name: string) {
  const project = { id: randomUUID(), name };
  db.prepare("INSERT INTO projects(id,name) VALUES(?,?)").run(
    project.id,
    project.name,
  );
  return project;
}
