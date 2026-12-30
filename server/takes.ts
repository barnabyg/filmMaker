import { retryTransfer, NeedsReview, temporary } from "./retry.ts";
import { existsSync } from "node:fs";
import { qwen } from "./qwen.ts";
import { InputError } from "./http.ts";
import { h3Profile } from "../shared/h3.ts";
import { h3AudioLoaders, h3Loaders } from "./h3.ts";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Project, Take, RenderSettings } from "../shared/types.ts";
import { openingProfile, textProfile } from "../shared/types.ts";
import { db, library } from "./store.ts";
import { importImage } from "./assets.ts";
import { transferAsset } from "./transfer.ts";
import {
  backend,
  buildGraph,
  locateOutputs,
  downloadOutput,
  downloadImage,
  submit,
  findSubmission,
  finishReferenceRender,
  RejectedSubmission,
  type WorkflowGraph,
} from "./generator.ts";
import { sourceFrame } from "../shared/source-frame.ts";
import { trackRender } from "./render-progress.ts";
import { extractFrame, inspectMedia, nativeMediaProblem } from "./media.ts";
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
export function inheritedGuidance({
  profile,
  shotId,
  loras,
  references,
  cast,
  setting,
  voices,
}: Take) {
  return { profile, shotId, loras, references, cast, setting, voices };
}
export function newTake(
  project: Project,
  prompt: string,
  seed: number,
  settings: RenderSettings,
  {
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
      | "cast"
      | "setting"
      | "voices"
      | "references"
    >
  > = {},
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
  return take;
}
export function storedGraph(id: string): WorkflowGraph {
  const row = db.prepare("SELECT graph FROM takes WHERE id=?").get(id);
  if (!row) throw Error("The approved take graph is missing.");
  return JSON.parse(String(row.graph));
}
export function storeTake(take: Take, graph = buildGraph(take)) {
  db.prepare(
    "INSERT INTO takes(id,project_id,record,graph) VALUES(?,?,?,?)",
  ).run(take.id, take.projectId, JSON.stringify(take), JSON.stringify(graph));
}
export function saveTake(take: Take) {
  db.prepare(
    "UPDATE takes SET record=?,backend_id=COALESCE(?,backend_id) WHERE id=?",
  ).run(JSON.stringify(take), take.submission?.promptId ?? null, take.id);
}
let running = false;
export function rendering() {
  return running;
}
// Share the take worker's GPU slot. Takes queued during the batch resume on release.
export const withReferenceRender = withGpuSlot;
export async function withGpuSlot<T>(
  run: () => Promise<T>,
  purpose = "creating references",
) {
  if (running)
    throw new InputError(`Wait for rendering to finish before ${purpose}.`);
  running = true;
  try {
    return await run();
  } finally {
    running = false;
    drain();
  }
}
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
      saveTake(take);
    }
    const row = db
      .prepare(
        `SELECT record, graph, backend_id FROM takes
         WHERE json_extract(record,'$.status')='rendering' OR (json_extract(record,'$.status')='queued'
           AND id NOT IN (
             SELECT choice.value FROM cuts, json_each(cuts.record,'$.takeIds') choice
             WHERE cuts.status='rendering' AND json_extract(cuts.record,'$.pauseRequested')=1
           ))
         ORDER BY json_extract(record,'$.status')='rendering' DESC, rowid LIMIT 1`,
      )
      .get();
    if (!row) return;
    const take: Take = JSON.parse(String(row.record));
    const file = takePath(take);
    const temp = `${file}.part`;
    const onBackendResponse = () => {
      take.lastBackendUpdate = Date.now();
      saveTake(take);
    };
    take.submission ??= {
      backend,
      // Older libraries recorded only the prompt ID. An interrupted legacy take
      // may have crossed the submission boundary even when that ID is missing.
      ...(take.status === "rendering" ? { sentAt: Date.now() } : {}),
      ...(row.backend_id ? { promptId: String(row.backend_id) } : {}),
    };
    const submission = take.submission;
    const outputNode = take.profile === h3Profile.id ? "92" : "14";
    take.status = "rendering";
    take.renderStartedAt ??= submission.sentAt ?? Date.now();
    delete take.renderFinishedAt;
    saveTake(take);
    const monitor = trackRender(take);
    try {
      const graph: WorkflowGraph = JSON.parse(String(row.graph));
      if (!submission.sentAt) submission.backend = backend;
      if (submission.backend !== backend)
        throw new NeedsReview(
          `Restore COMFYUI_URL to ${submission.backend} and check this take again.`,
        );
      await mkdir(path.dirname(file), { recursive: true });
      if (!submission.sentAt) {
        if (take.continuation && !take.openingImage) {
          const { takeId, binding } = take.continuation;
          const source = findTake(takeId);
          try {
            if (
              source?.status !== "ready" ||
              source.projectId !== take.projectId
            )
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
            take.renderFinishedAt = Date.now();
            saveTake(take);
            continue;
          }
        }
        if (take.openingImage) {
          graph["15"].inputs.image = await transferAsset(
            backend,
            take.projectId,
            take.openingImage,
            onBackendResponse,
          );
        }
        for (const [index, ref] of (take.references ?? []).entries()) {
          graph[h3Loaders[index]].inputs.image = await transferAsset(
            backend,
            take.projectId,
            ref.image,
            onBackendResponse,
          );
        }
        for (const [i, v] of (take.voices ?? []).entries()) {
          graph[h3AudioLoaders[i]].inputs.audio = await transferAsset(
            backend,
            take.projectId,
            v.asset,
            onBackendResponse,
          );
        }
        if (take.openingImage || take.references?.length) {
          db.prepare("UPDATE takes SET graph=? WHERE id=?").run(
            JSON.stringify(graph),
            take.id,
          );
        }
        await qwen?.beforeSubmit(take.id);
        await finishReferenceRender();
        monitor.connect(graph);
        submission.sentAt = Date.now();
        saveTake(take);
        try {
          submission.promptId = await submit(
            graph,
            onBackendResponse,
            take.shotId ? take.id : undefined,
          );
        } catch (error) {
          if (error instanceof RejectedSubmission) throw error;
        }
      } else if (!submission.output) monitor.connect(graph);
      const published = existsSync(file);
      if (!published) {
        submission.promptId ??= await retryTransfer(() =>
          findSubmission(`filmMaker/${take.id}`, outputNode, onBackendResponse),
        );
        saveTake(take);
        if (!submission.output) {
          const outputs = await locateOutputs(
            submission.promptId,
            take.id,
            outputNode,
            take.profile === openingProfile.id &&
              !take.openingImage &&
              !take.continuation,
            onBackendResponse,
          );
          submission.output = outputs.output;
          submission.stillOutput = outputs.stillOutput;
          saveTake(take);
        }
        monitor.collecting();
        if (submission.stillOutput && !take.openingImage) {
          const bytes = await downloadImage(
            submission.stillOutput,
            onBackendResponse,
          );
          take.openingImage = await importImage(
            take.projectId,
            `Generated opening · seed ${take.seed}.png`,
            bytes,
            take.id,
          );
          saveTake(take);
        }
        await downloadOutput(submission.output, temp, onBackendResponse);
      }
      monitor.verifying();
      take.media = await inspectMedia(published ? file : temp);
      if (
        take.profile === h3Profile.id &&
        !take.media.streams.includes("audio")
      )
        throw Error("H3 returned a video without its generated audio stream");
      if (take.draftTakeId) {
        const issue = nativeMediaProblem(take);
        if (issue) throw Error(issue);
      }
      if (!published) await rename(temp, file);
      take.status = "ready";
    } catch (error) {
      const uncertain =
        error instanceof NeedsReview ||
        (submission.sentAt &&
          !(error instanceof RejectedSubmission) &&
          (!submission.promptId || temporary(error)));
      take.status = uncertain ? "review" : "failed";
      const detail = error instanceof Error ? error.message : String(error);
      const identity = submission.promptId
        ? `job ${submission.promptId}`
        : `output prefix filmMaker/${take.id}`;
      take.error = uncertain
        ? `${detail}. Check ComfyUI for ${identity}, then select Recheck generator in the take monitor.`
        : detail;
      await rm(temp, { force: true });
    } finally {
      monitor.stop();
    }
    take.renderFinishedAt = Date.now();
    saveTake(take);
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
drain();
