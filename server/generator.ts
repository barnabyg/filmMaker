import { h3Graph } from "./h3.ts";
import { h3Profile } from "../shared/h3.ts";
import openingGraph from "../profiles/wan-opening-v1.json" with {
  type: "json",
};
import { openingProfile } from "../shared/opening.ts";
import graph from "../profiles/wan-text-v1.json" with { type: "json" };
import { setTimeout as sleep } from "node:timers/promises";
import { createWriteStream } from "node:fs";

import { pipeline } from "node:stream/promises";
import type { Take } from "../shared/types.ts";
export const backend = process.env.COMFYUI_URL ?? "http://127.0.0.1:8188";
const collectTimeoutMs = 10 * 60 * 1000;
export type WorkflowGraph = Record<
  string,
  { class_type: string; inputs: Record<string, unknown> }
>;
export function buildGraph(take: Take): WorkflowGraph {
  if (take.profile === h3Profile.id) return h3Graph(take);
  const opening = take.profile === openingProfile.id;
  const nodes: WorkflowGraph = structuredClone(opening ? openingGraph : graph);
  if (opening) {
    if (!take.openingImage && !take.continuation)
      throw Error("Missing opening image");
    nodes["15"].inputs.image = take.openingImage?.sha256 ?? "";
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
  if (!res.ok)
    throw Error(
      `ComfyUI ${route.split("?")[0]} (${res.status}): ${(await res.text()).slice(0, 1200)}`,
    );
  return res;
}
export async function submit(
  graph: ReturnType<typeof buildGraph>,
  onResponse: () => void,
): Promise<string> {
  const res = await request("/prompt", onResponse, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ prompt: graph }),
  });
  const submission = await res.json();
  if (typeof submission.prompt_id !== "string")
    throw Error("ComfyUI did not return a prompt ID");
  return submission.prompt_id;
}
interface Output {
  filename: string;
  subfolder?: string;
  type?: string;
}
interface History {
  status?: {
    status_str?: string;
    messages?: [string, { exception_message?: string }][];
  };
  outputs?: Record<string, Record<string, Output[]>>;
}
export async function collect(
  id: string,
  file: string,
  outputNode: string,
  onResponse: () => void,
) {
  const deadline = Date.now() + 6 * 60 * 60 * 1000;
  while (Date.now() < deadline) {
    const response = await request(
      `/history/${encodeURIComponent(id)}`,
      onResponse,
    );
    const history: Record<string, History> = await response.json();
    const job = history[id];
    if (!job) {
      await sleep(1000);
      continue;
    }
    if (job.status?.status_str === "error") {
      throw Error(
        job.status.messages?.find(([name]) => name === "execution_error")?.[1]
          .exception_message ?? "ComfyUI execution failed",
      );
    }
    const outputs = job.outputs?.[outputNode];
    const video = Object.values(outputs ?? {})
      .flat()
      .find(
        (item) =>
          item.type === "output" &&
          item.filename?.toLowerCase().endsWith(".mp4"),
      );
    if (!video)
      throw Error(`ComfyUI output node ${outputNode} returned no saved MP4`);
    const query = new URLSearchParams({
      filename: video.filename,
      subfolder: video.subfolder ?? "",
      type: "output",
    });
    const media = await request(
      `/view?${query}`,
      onResponse,
      undefined,
      collectTimeoutMs,
    );
    if (!media.body) throw Error("ComfyUI returned empty media");
    await pipeline(media.body, createWriteStream(file, { flags: "wx" }));
    return;
  }
  throw Error("ComfyUI did not finish the render within six hours");
}
