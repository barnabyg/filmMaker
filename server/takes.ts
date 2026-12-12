import { h3Profile } from "../shared/h3.ts";
import { h3Loaders } from "./h3.ts";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Project, Take, RenderSettings } from "../shared/types.ts";
import { textProfile } from "../shared/types.ts";
import { db, library } from "./store.ts";
import { importImage } from "./assets.ts";
import { transferImage } from "./transfer.ts";
import {
  backend,
  buildGraph,
  collect,
  submit,
  type WorkflowGraph,
} from "./generator.ts";
import { sourceFrame } from "./source-frame.ts";
import { extractFrame, inspectMedia } from "./media.ts";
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
  {
    defer,
    profile = textProfile.id,
    ...guidance
  }: Partial<
    Pick<
      Take,
      | "profile"
      | "openingImage"
      | "loras"
      | "shotId"
      | "continuation"
      | "references"
    >
  > & {
    defer?: boolean;
  } = {},
): Take {
  const take: Take = {
    id: randomUUID(),
    projectId: project.id,
    prompt,
    seed,
    settings,
    profile,
    ...guidance,
    status:
      guidance.continuation && !guidance.openingImage ? "waiting" : "queued",
  };
  storeTake(take);
  if (!defer) drain();
  return take;
}
export function storeTake(take: Take) {
  const graph = buildGraph(take);
  db.prepare(
    "INSERT INTO takes(id,project_id,record,graph) VALUES(?,?,?,?)",
  ).run(take.id, take.projectId, JSON.stringify(take), JSON.stringify(graph));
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
    const waiting = db
      .prepare(
        "SELECT record FROM takes WHERE json_extract(record,'$.status')='waiting' ORDER BY rowid",
      )
      .all();
    for (const row of waiting) {
      const take: Take = JSON.parse(String(row.record));
      const link = take.continuation;
      const source = link && findTake(link.takeId);
      if (source && ["waiting", "queued", "rendering"].includes(source.status))
        continue;
      if (!link || !source || source.status !== "ready") {
        take.status = "blocked";
        take.error = `Source take ${link?.takeId} is ${source?.status ?? "missing"}. Frame ${link?.frame} is unavailable.`;
      } else {
        take.status = "queued";
      }
      save(take);
    }
    const row = db
      .prepare(
        `SELECT record, graph FROM takes
         WHERE json_extract(record,'$.status')='queued'
           AND id NOT IN (
             SELECT choice.value FROM cuts, json_each(cuts.record,'$.takeIds') choice
             WHERE cuts.status='rendering' AND json_extract(cuts.record,'$.pauseRequested')=1
           )
         ORDER BY rowid LIMIT 1`,
      )
      .get();
    if (!row) return;
    const take: Take = JSON.parse(String(row.record));
    const file = takePath(take);
    const temp = `${file}.part`;
    const onBackendResponse = () => {
      take.lastBackendUpdate = Date.now();
      save(take);
    };
    take.status = "rendering";
    save(take);
    try {
      if (take.continuation && !take.openingImage) {
        const { takeId, binding } = take.continuation;
        const source = findTake(takeId);
        try {
          if (source?.status !== "ready" || source.projectId !== take.projectId)
            throw Error("Source take unavailable");
          if (binding?.cutEnd)
            take.continuation.frame = sourceFrame(source, binding.cutEnd);
          const { frame } = take.continuation;
          const bytes = await extractFrame(takePath(source), frame);
          take.openingImage = await importImage(
            take.projectId,
            `Frame ${frame} of take ${takeId}.png`,
            bytes,
          );
        } catch (e) {
          take.status = "blocked";
          take.error = `Cannot use frame ${take.continuation.frame} of source take ${takeId}: ${(e as Error).message}`;
          save(take);
          continue;
        }
      }
      await mkdir(path.dirname(file), { recursive: true });
      const graph: WorkflowGraph = JSON.parse(String(row.graph));
      if (take.openingImage) {
        graph["15"].inputs.image = await transferImage(
          backend,
          take.projectId,
          take.openingImage,
          onBackendResponse,
        );
      }
      for (const [index, ref] of (take.references ?? []).entries()) {
        graph[h3Loaders[index]].inputs.image = await transferImage(
          backend,
          take.projectId,
          ref.image,
          onBackendResponse,
        );
      }
      if (take.openingImage || take.references?.length) {
        db.prepare("UPDATE takes SET graph=? WHERE id=?").run(
          JSON.stringify(graph),
          take.id,
        );
      }
      const id = await submit(graph, onBackendResponse);
      db.prepare("UPDATE takes SET backend_id=? WHERE id=?").run(id, take.id);
      await collect(
        id,
        temp,
        take.profile === h3Profile.id ? "92" : "14",
        onBackendResponse,
      );
      take.media = await inspectMedia(temp);
      if (
        take.profile === h3Profile.id &&
        !take.media.streams.includes("audio")
      )
        throw Error("H3 returned a video without its generated audio stream");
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
