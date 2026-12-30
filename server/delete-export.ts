import { rm } from "node:fs/promises";
import type { Cut } from "../shared/film.ts";
import { filmPath } from "./assemble.ts";
import { db } from "./store.ts";

// A crash or a player holding the MP4 open must not orphan the export.
db.exec(
  "CREATE TABLE IF NOT EXISTS pending_exports(id INTEGER PRIMARY KEY, project_id TEXT NOT NULL)",
);

async function removeFile(cut: Pick<Cut, "id" | "projectId">) {
  try {
    if (!/^[\w-]+$/.test(cut.projectId) || !Number.isSafeInteger(cut.id))
      throw new Error("Invalid cut path");
    await rm(filmPath(cut), { force: true });
    db.prepare("DELETE FROM pending_exports WHERE id=?").run(cut.id);
    return true;
  } catch (error) {
    console.error("Could not remove earlier cut MP4", cut.id, error);
    return false;
  }
}

for (const row of db
  .prepare("SELECT id, project_id FROM pending_exports")
  .all())
  void removeFile({ id: Number(row.id), projectId: String(row.project_id) });

export function deleteExport(cut: Cut) {
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("INSERT INTO pending_exports VALUES(?,?)").run(
      cut.id,
      cut.projectId,
    );
    // The optional comparison link is not a render dependency.
    db.prepare(`UPDATE cuts SET record=json_remove(record,'$.previousFilmId')
      WHERE project_id=? AND json_extract(record,'$.previousFilmId')=?`).run(
      cut.projectId,
      cut.id,
    );
    db.prepare("DELETE FROM cuts WHERE project_id=? AND id=?").run(
      cut.projectId,
      cut.id,
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return removeFile(cut);
}
