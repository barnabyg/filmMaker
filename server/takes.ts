import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Project, Take, RenderSettings } from "../shared/types.ts";
import { textProfile } from "../shared/types.ts";
import { db, library } from "./store.ts";
import { buildGraph, collect, submit } from "./generator.ts";
import { inspectMedia } from "./media.ts";
db.exec(
  "CREATE TABLE IF NOT EXISTS takes(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),record TEXT NOT NULL,graph TEXT NOT NULL,backend_id TEXT)",
);
export function takes(projectId: string): Take[] {
  return db
    .prepare("SELECT record FROM takes WHERE project_id=? ORDER BY rowid DESC")
    .all(projectId)
    .map((row) => JSON.parse(String(row.record)));
}
export function findTake(id: string): Take | undefined {
  const row = db.prepare("SELECT record FROM takes WHERE id=?").get(id);
  return row && JSON.parse(String(row.record));
}
export const takePath = (take: Take) =>
  path.join(library, take.projectId, "takes", `${take.id}.mp4`);
export function enqueue(
  project: Project,
  prompt: string,
  seed: number,
  settings: RenderSettings,
  options: { defer?: boolean } = {},
): Take {
  const take: Take = {
    id: randomUUID(),
    projectId: project.id,
    prompt,
    seed,
    settings,
    profile: textProfile.id,
    status: "queued",
  };
  const graph = buildGraph(take);
  db.prepare(
    "INSERT INTO takes(id,project_id,record,graph) VALUES(?,?,?,?)",
  ).run(take.id, project.id, JSON.stringify(take), JSON.stringify(graph));
  if (!options.defer) drain();
  return take;
}
function save(take: Take) {
  db.prepare("UPDATE takes SET record=? WHERE id=?").run(
    JSON.stringify(take),
    take.id,
  );
}
let running = false;
async function work() {
  while (true) {
    const row = db
      .prepare(
        "SELECT record,graph FROM takes WHERE json_extract(record,'$.status')='queued' ORDER BY rowid LIMIT 1",
      )
      .get();
    if (!row) return;
    const take: Take = JSON.parse(String(row.record));
    const file = takePath(take);
    const temp = `${file}.part`;
    try {
      take.status = "rendering";
      save(take);
      await mkdir(path.dirname(file), { recursive: true });
      const id = await submit(JSON.parse(String(row.graph)));
      db.prepare("UPDATE takes SET backend_id=? WHERE id=?").run(id, take.id);
      await collect(id, temp);
      take.media = await inspectMedia(temp);
      await rename(temp, file);
      take.status = "ready";
    } catch (error) {
      take.status = "failed";
      take.error = error instanceof Error ? error.message : String(error);
      await rm(temp, { force: true });
    }
    save(take);
  }
}
export function drain() {
  if (!running) {
    running = true;
    void work().finally(() => {
      running = false;
    });
  }
}
db.exec(
  "UPDATE takes SET record=json_set(record,'$.status','failed','$.error','Studio restarted during rendering. Check ComfyUI history before submitting another take.') WHERE json_extract(record,'$.status')='rendering'",
);
drain();
