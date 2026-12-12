import graph from "../profiles/wan-text-v1.json" with { type: "json" };
import { setTimeout as sleep } from "node:timers/promises";
import { createWriteStream } from "node:fs";

import { pipeline } from "node:stream/promises";
import type { Take } from "../shared/types.ts";
const backend = process.env.COMFYUI_URL ?? "http://127.0.0.1:8188";
const collectTimeoutMs = 10 * 60 * 1000;
export function buildGraph(take: Take) {
  const nodes = structuredClone(graph);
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
async function request(route: string, init?: RequestInit, timeout = 60000) {
  const res = await fetch(new URL(route, backend), {
    signal: AbortSignal.timeout(timeout),
    ...init,
  });
  if (!res.ok)
    throw Error(
      `ComfyUI ${route.split("?")[0]} (${res.status}): ${(await res.text()).slice(0, 1200)}`,
    );
  return res;
}
export async function submit(
  graph: ReturnType<typeof buildGraph>,
): Promise<string> {
  const res = await request("/prompt", {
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
export async function collect(id: string, file: string) {
  const deadline = Date.now() + 6 * 60 * 60 * 1000;
  while (Date.now() < deadline) {
    const response = await request(`/history/${encodeURIComponent(id)}`);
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
    const outputs = job.outputs?.["14"];
    const video = Object.values(outputs ?? {})
      .flat()
      .find(
        (item) =>
          item.type === "output" &&
          item.filename?.toLowerCase().endsWith(".mp4"),
      );
    if (!video) throw Error("ComfyUI output node 14 returned no saved MP4");
    const query = new URLSearchParams({
      filename: video.filename,
      subfolder: video.subfolder ?? "",
      type: "output",
    });
    const media = await request(`/view?${query}`, undefined, collectTimeoutMs);
    if (!media.body) throw Error("ComfyUI returned empty media");
    await pipeline(media.body, createWriteStream(file, { flags: "wx" }));
    return;
  }
  throw Error("ComfyUI did not finish the render within six hours");
}
