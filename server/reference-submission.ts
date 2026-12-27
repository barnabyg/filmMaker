import type { ReferenceSubmission } from "../shared/film.ts";
import { importImage, projectImages } from "./assets.ts";
import {
  backend,
  downloadImage,
  findSubmission,
  locateReference,
  RejectedSubmission,
  ExecutionFailed,
  submitReference,
  type WorkflowGraph,
} from "./generator.ts";
import { NeedsReview, retryTransfer } from "./retry.ts";
import { db } from "./store.ts";

export type SaveReference = (
  job: ReferenceSubmission | "ready" | "failed",
  rejected?: ReferenceSubmission,
) => void;

// Guided proposals have no film job. Keep the in-flight submission separate
// from the outline, which a new brief can replace.
db.exec(
  "CREATE TABLE IF NOT EXISTS guided_references(project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, job TEXT NOT NULL)",
);

export function guidedReference(
  projectId: string,
): ReferenceSubmission | undefined {
  const row = db
    .prepare("SELECT job FROM guided_references WHERE project_id=?")
    .get(projectId);
  return row && JSON.parse(String(row.job));
}

export function saveGuidedReference(projectId: string): SaveReference {
  return (state) => {
    if (typeof state === "string") {
      db.prepare("DELETE FROM guided_references WHERE project_id=?").run(
        projectId,
      );
      return;
    }
    const pending = guidedReference(projectId);
    if (pending && pending.id !== state.id)
      throw new NeedsReview(
        "Recheck the original image with Plan timed beats.",
      );
    db.prepare(
      "INSERT OR REPLACE INTO guided_references(project_id,job) VALUES(?,?)",
    ).run(projectId, JSON.stringify(state));
  };
}

// A saved intent is already past the submit boundary. Recover by prefix if
// the process died before ComfyUI returned its prompt ID.
export async function collectReference(
  projectId: string,
  job: ReferenceSubmission,
  save?: SaveReference,
  graph?: WorkflowGraph,
) {
  const existing = projectImages(projectId).find(
    (image) => image.id === job.id,
  );
  if (existing) {
    save?.("ready");
    return existing;
  }
  if (job.backend !== backend)
    throw new NeedsReview(
      `Restore COMFYUI_URL to ${job.backend} to recheck this image.`,
    );
  if (graph) {
    save?.(job);
    try {
      job.promptId = await submitReference(graph);
    } catch (error) {
      if (error instanceof RejectedSubmission || !save) {
        save?.("failed", job);
        throw error;
      }
    }
  }
  job.promptId ??= await retryTransfer(() =>
    findSubmission(`filmMaker/${job.id}-reference`, "113", () => {}),
  );
  save?.(job);
  try {
    job.output ??= await locateReference(job.promptId, job.id);
  } catch (error) {
    if (error instanceof ExecutionFailed) save?.("failed");
    throw error;
  }
  save?.(job);
  const bytes = await downloadImage(job.output, () => {});
  const image = await importImage(
    projectId,
    job.subject,
    bytes,
    job.id,
    job.generated,
  );
  save?.("ready");
  return image;
}
