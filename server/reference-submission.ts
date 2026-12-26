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

export type SaveReference = (
  job: ReferenceSubmission | "ready" | "failed",
) => void;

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
        save?.("failed");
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
