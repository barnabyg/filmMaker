import {
  retryTransfer,
  httpFailure,
  TemporaryFailure,
  NeedsReview,
} from "./retry.ts";
import { h3Graph } from "./h3.ts";
import { h3Profile } from "../shared/h3.ts";
import openingGraph from "../profiles/wan-opening-v1.json" with {
  type: "json",
};
import { openingProfile } from "../shared/opening.ts";
import graph from "../profiles/wan-text-v1.json" with { type: "json" };
import stillGraph from "../profiles/wan-opening-still-v1.json" with {
  type: "json",
};
import { setTimeout as sleep } from "node:timers/promises";
import { createWriteStream } from "node:fs";

import { pipeline } from "node:stream/promises";
import type { Take } from "../shared/types.ts";
export const backend = process.env.COMFYUI_URL || "http://127.0.0.1:8189";
const collectTimeoutMs = 10 * 60 * 1000;
export type WorkflowGraph = Record<
  string,
  { class_type: string; inputs: Record<string, unknown> }
>;
export function referenceGraph(
  prompt: string,
  seed: number,
  id: string,
  { width, height }: { width: number; height: number },
) {
  // The versioned still graph shares its encoder, VAE and conditioning with Wan opening.
  const nodes: WorkflowGraph = structuredClone({
    "3": openingGraph["3"],
    "4": openingGraph["4"],
    "5": openingGraph["5"],
    "6": openingGraph["6"],
    ...stillGraph,
  });
  nodes["5"].inputs.text = prompt;
  Object.assign(nodes["107"].inputs, { width, height });
  Object.assign(nodes["110"].inputs, {
    noise_seed: seed,
    steps: 20,
    end_at_step: 10,
  });
  Object.assign(nodes["111"].inputs, {
    noise_seed: seed,
    steps: 20,
    start_at_step: 10,
    end_at_step: 20,
  });
  nodes["113"].inputs.filename_prefix = `filmMaker/${id}-reference`;
  return nodes;
}
// Keep the approved video graph, including its exact model and sampler inputs.
// A generated Wan still is now a library image. Never run the still pass again.
export function finalGraph(nodes: WorkflowGraph, take: Take) {
  const h3 = take.profile === h3Profile.id;
  const { width, height } = take.settings;
  Object.assign(nodes[h3 ? "136" : "7"].inputs, { width, height });
  nodes[h3 ? "92" : "14"].inputs.filename_prefix = `filmMaker/${take.id}`;
  if (take.profile === openingProfile.id) {
    for (const id of Object.keys(stillGraph)) delete nodes[id];
    nodes["7"].inputs.start_image = ["15", 0];
    nodes["15"] = structuredClone(openingGraph["15"]);
    nodes["15"].inputs.image = take.openingImage?.sha256 ?? "";
  }
  return nodes;
}

export function buildGraph(take: Take): WorkflowGraph {
  if (take.profile === h3Profile.id) return h3Graph(take);
  const opening = take.profile === openingProfile.id;
  const nodes: WorkflowGraph = structuredClone(opening ? openingGraph : graph);
  if (opening) {
    if (take.openingImage || take.continuation) {
      nodes["15"].inputs.image = take.openingImage?.sha256 ?? "";
    } else {
      // Both sampling passes use the opening workflow's prompt, encoder and VAE.
      Object.assign(nodes, structuredClone(stillGraph));
      delete nodes["15"];
      Object.assign(nodes["107"].inputs, {
        width: take.settings.width,
        height: take.settings.height,
      });
      nodes["110"].inputs.noise_seed = take.seed;
      nodes["111"].inputs.noise_seed = take.seed;
      nodes["113"].inputs.filename_prefix = `filmMaker/${take.id}-opening`;
      nodes["7"].inputs.start_image = nodes["113"].inputs.images;
    }
    const accelerated = openingProfile.loras.every((expected) =>
      take.loras?.some(
        (l) => l.stage === expected.stage && l.file === expected.file,
      ),
    );
    for (const id of ["16", "17"]) delete nodes[id];
    nodes["8"].inputs.model = ["1", 0];
    nodes["9"].inputs.model = ["2", 0];
    if (!accelerated) {
      Object.assign(nodes["10"].inputs, {
        steps: 20,
        end_at_step: 10,
        cfg: 3.5,
      });
      Object.assign(nodes["11"].inputs, {
        steps: 20,
        start_at_step: 10,
        end_at_step: 20,
        cfg: 3.5,
      });
    }
    nodes["11"].inputs.noise_seed = take.seed;
  }
  for (const [i, lora] of (take.loras ?? []).entries()) {
    const target = nodes[lora.stage === "high" ? "8" : "9"];
    const id = String(16 + i);
    nodes[id] = {
      class_type: "LoraLoaderModelOnly",
      inputs: {
        model: target.inputs.model,
        lora_name: lora.file,
        strength_model: lora.strength,
      },
    };
    target.inputs.model = [id, 0];
  }
  nodes["5"].inputs.text = take.prompt;
  nodes["10"].inputs.noise_seed = take.seed;
  Object.assign(nodes["7"].inputs, {
    width: take.settings.width,
    height: take.settings.height,
    length: take.settings.frames,
  });
  nodes["13"].inputs.fps = take.settings.fps;
  nodes["14"].inputs.filename_prefix = `filmMaker/${take.id}`;
  return nodes;
}
async function request(
  route: string,
  onResponse: () => void,
  init?: RequestInit,
  timeout = 60000,
) {
  const res = await fetch(new URL(route, backend), {
    signal: AbortSignal.timeout(timeout),
    ...init,
  });
  onResponse();
  if (!res.ok) {
    const message = `ComfyUI ${route.split("?")[0]} (${res.status}): ${(await res.text()).slice(0, 1200)}`;
    if (route === "/prompt" && res.status === 400)
      throw new RejectedSubmission(message);
    if (route.startsWith("/view?") && res.status === 404)
      throw new NeedsReview(message);
    throw httpFailure(res.status, message);
  }
  return res;
}
type QueueEntry = [number, string, WorkflowGraph];
async function queued(onResponse: () => void): Promise<QueueEntry[]> {
  const queue = (await (await request("/queue", onResponse)).json()) as {
    queue_running: QueueEntry[];
    queue_pending: QueueEntry[];
  };
  return [...queue.queue_running, ...queue.queue_pending];
}
export async function generatorConnected() {
  try {
    const response = await request(
      "/system_stats",
      () => {},
      { redirect: "error" },
      5000,
    );
    return Array.isArray((await response.json()).devices);
  } catch {
    // A backend error may include credentials or private installation details.
    return false;
  }
}

let referenceReleasePending = false;
/** Total device usage, including other applications. Optional and sampled. */
export async function usedVram() {
  try {
    const response = await request(
      "/system_stats",
      () => {},
      { redirect: "error" },
      5000,
    );
    const { devices } = await response.json();
    const { vram_total: total, vram_free: free } = devices[0];
    if (
      Number.isSafeInteger(total) &&
      total > 0 &&
      Number.isSafeInteger(free) &&
      free >= 0 &&
      free <= total
    )
      return total - free;
  } catch {
    // A missing stats endpoint cannot prevent a render.
  }
}
export async function freeGenerator(purpose?: string, minimumVram = 0) {
  const noop = () => {};
  try {
    if ((await queued(noop)).length)
      throw Error(
        `ComfyUI is busy. Finish the queued renders before ${purpose ?? "loading Qwen4"}.`,
      );
  } catch (error) {
    if (
      !purpose &&
      (error as { cause?: NodeJS.ErrnoException }).cause?.code ===
        "ECONNREFUSED"
    )
      return;
    throw error;
  }
  await request("/free", noop, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ unload_models: true, free_memory: true }),
  });
  // ComfyUI acknowledges /free before the queue worker evicts its models.
  const deadline = Date.now() + 120000;
  do {
    await sleep(500);
    const { devices } = await (await request("/system_stats", noop)).json();
    if (
      devices.every(
        (d: { torch_vram_total: number }) =>
          d.torch_vram_total < 512 * 1024 * 1024,
      )
    ) {
      if (!(await queued(noop)).length) {
        if (
          minimumVram &&
          !(
            Number.isFinite(devices[0]?.vram_free) &&
            devices[0].vram_free >= minimumVram
          )
        )
          throw Error(
            `Insufficient free GPU memory for ${purpose}. Allow at least ${Math.ceil(minimumVram / 1024 ** 2)} MiB.`,
          );
        referenceReleasePending = false;
        return;
      }
      break;
    }
  } while (Date.now() < deadline);
  throw Error(
    "ComfyUI has not released GPU memory. Wait for it to finish and try Plan shots again.",
  );
}
// If the last batch failed to release Wan, verify the handoff before a queued take.
export async function finishReferenceRender() {
  if (referenceReleasePending) await freeGenerator("starting the next render");
}
export async function findSubmission(
  prefix: string,
  outputNode: string,
  onResponse: () => void,
) {
  const entries = await queued(onResponse);
  const matches = (entry: QueueEntry) =>
    entry[2]?.[outputNode]?.inputs?.filename_prefix === prefix;
  const history = (await (
    await request("/history", onResponse)
  ).json()) as Record<string, { prompt?: QueueEntry }>;
  const ids = new Set([
    ...entries.filter(matches).map((entry) => entry[1]),
    ...Object.entries(history)
      .filter(([, job]) => job.prompt && matches(job.prompt))
      .map(([id]) => id),
  ]);
  if (!ids.size)
    throw new TemporaryFailure(
      `No matching job for ${prefix} in the ComfyUI queue or history`,
    );
  if (ids.size !== 1)
    throw new NeedsReview(
      `Found ${ids.size} matching ComfyUI jobs for ${prefix}`,
    );
  return [...ids][0];
}

export class RejectedSubmission extends Error {}
export async function submit(
  graph: ReturnType<typeof buildGraph>,
  onResponse: () => void,
  clientId?: string,
): Promise<string> {
  const res = await request("/prompt", onResponse, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: graph, client_id: clientId }),
  });
  const submission = await res.json();
  if (typeof submission.prompt_id !== "string" || !submission.prompt_id.trim())
    throw Error("ComfyUI did not return a prompt ID");
  return submission.prompt_id;
}
interface Output {
  filename: string;
  subfolder?: string;
  type?: string;
}
interface History {
  prompt?: QueueEntry;
  status?: {
    status_str?: string;
    completed?: boolean;
    messages?: [string, { exception_message?: string }][];
  };
  outputs?: Record<string, Record<string, Output[]>>;
}
function savedOutput(job: History, node: string, extension: ".mp4" | ".png") {
  const output = Object.values(job.outputs?.[node] ?? {})
    .flat()
    .find(
      (item) =>
        item?.type === "output" &&
        typeof item.filename === "string" &&
        item.filename.toLowerCase().endsWith(extension) &&
        (item.subfolder === undefined || typeof item.subfolder === "string"),
    );
  if (!output)
    throw new NeedsReview(
      `ComfyUI output node ${node} returned no saved ${extension.slice(1).toUpperCase()}`,
    );
  return { filename: output.filename, subfolder: output.subfolder ?? "" };
}
export class ExecutionFailed extends Error {}
async function waitForJob(
  id: string,
  node: string,
  prefix: string,
  onResponse: () => void,
) {
  const deadline = Date.now() + 6 * 60 * 60 * 1000;
  while (Date.now() < deadline) {
    const history: Record<string, History> = await retryTransfer(async () => {
      const response = await request(
        `/history/${encodeURIComponent(id)}`,
        onResponse,
      );
      const history = (await response.json()) as Record<string, History>;
      if (!history || typeof history !== "object" || Array.isArray(history))
        throw new NeedsReview(`Malformed ComfyUI history for job ${id}`);
      if (
        !history[id] &&
        !(await queued(onResponse)).some((entry) => entry[1] === id)
      )
        throw new TemporaryFailure(
          `Job ${id} is missing from the ComfyUI queue and history`,
        );
      return history;
    }).catch((error) => {
      throw new NeedsReview(
        `Cannot confirm history for job ${id}. ${(error as Error).message}`,
      );
    });
    const job = history[id];
    if (!job) {
      await sleep(1000);
      continue;
    }
    if (
      job.prompt?.[1] !== id ||
      job.prompt[2]?.[node]?.inputs?.filename_prefix !== prefix
    )
      throw new NeedsReview(
        `ComfyUI history did not confirm the submitted graph for job ${id}`,
      );
    if (job.status?.status_str === "error" && job.status.completed === false) {
      throw new ExecutionFailed(
        job.status.messages?.find(([name]) => name === "execution_error")?.[1]
          .exception_message ?? "ComfyUI execution failed",
      );
    }
    if (job.status?.status_str !== "success" || job.status.completed !== true)
      throw new NeedsReview(`Incomplete ComfyUI history for job ${id}`);
    return job;
  }
  throw new NeedsReview("ComfyUI did not finish the render within six hours");
}
export async function locateOutputs(
  id: string,
  takeId: string,
  outputNode: string,
  generatedOpening: boolean,
  onResponse: () => void,
) {
  const job = await waitForJob(
    id,
    outputNode,
    `filmMaker/${takeId}`,
    onResponse,
  );
  return {
    output: savedOutput(job, outputNode, ".mp4"),
    stillOutput: generatedOpening ? savedOutput(job, "113", ".png") : undefined,
  };
}
export async function locateReference(id: string, imageId: string) {
  return savedOutput(
    await waitForJob(id, "113", `filmMaker/${imageId}-reference`, () => {}),
    "113",
    ".png",
  );
}
export async function submitReference(graph: WorkflowGraph) {
  const noop = () => {};
  referenceReleasePending = true;
  return submit(graph, noop);
}
function requestOutput(
  output: { filename: string; subfolder: string },
  onResponse: () => void,
) {
  const query = new URLSearchParams({ ...output, type: "output" });
  return request(`/view?${query}`, onResponse, undefined, collectTimeoutMs);
}
export function downloadImage(
  output: { filename: string; subfolder: string },
  onResponse: () => void,
) {
  return retryTransfer(async () =>
    Buffer.from(await (await requestOutput(output, onResponse)).arrayBuffer()),
  );
}
export async function downloadOutput(
  video: { filename: string; subfolder: string },
  file: string,
  onResponse: () => void,
) {
  await retryTransfer(async () => {
    const media = await requestOutput(video, onResponse);
    if (!media.body) throw Error("ComfyUI returned empty media");
    await pipeline(media.body, createWriteStream(file, { flags: "w" }));
  });
}
