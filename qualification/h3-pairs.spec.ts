import { test } from "@playwright/test";
import { createReadStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import template from "../profiles/h3-ref2va-v1.json" with { type: "json" };
import { capturePairs } from "./h3-pairs.ts";
import { configuredPortable } from "./local-studio.ts";

const backend = "http://127.0.0.1:8189";
const hour = 60 * 60 * 1000;
const gpu = process.env.FILMMAKER_STUDY_GPU ?? "RTX 4090";
if (gpu !== "RTX 4090" && gpu !== "RTX 3090")
  throw Error("FILMMAKER_STUDY_GPU must be RTX 4090 or RTX 3090.");

async function modelVersions(root: string) {
  const versions: Record<string, string> = {};
  const timeout = AbortSignal.timeout(hour);
  for (const file of [
    `diffusion_models/${template["127"].inputs.unet_name}`,
    `text_encoders/${template["128"].inputs.clip_name}`,
    `vae/${template["119"].inputs.vae_name}`,
    `vae/${template["120"].inputs.vae_name}`,
  ]) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path.join(root, file), {
      signal: timeout,
    }))
      hash.update(chunk);
    versions[file] = hash.digest("hex");
  }
  return versions;
}

test(`review H3 draft and final pairs on the dedicated ${gpu}`, async ({
  page,
  request,
  browser,
}) => {
  test.setTimeout(20 * hour);
  if (process.env.COMFYUI_URL !== backend)
    throw Error(
      "Start the dedicated generator and explicitly set COMFYUI_URL to " +
        backend,
    );
  const { system, devices } = await (
    await request.get(`${backend}/system_stats`, { failOnStatusCode: true })
  ).json();
  if (
    !devices[0]?.name.includes(gpu) ||
    !devices[0]?.vram_total ||
    !system.comfyui_version
  )
    throw Error(`Expected ${gpu} and ComfyUI version information.`);
  const root = path.join(await configuredPortable(), "ComfyUI/models");
  const weights = await modelVersions(root);
  const queue = await (
    await request.get(`${backend}/queue`, { failOnStatusCode: true })
  ).json();
  if (queue.queue_running.length || queue.queue_pending.length)
    throw Error("Wait for the generator to become idle.");
  const parent = path.resolve(
    process.env.FILMMAKER_QUALIFICATION_DIR || "projects/h3-studies",
  );
  await mkdir(parent, { recursive: true });
  const dir = path.join(parent, `h3-${Date.now()}`);
  console.log("Study directory", dir);
  await capturePairs(page, backend, dir, {
    started: new Date().toISOString(),
    node: process.version,
    browser: browser.version(),
    devices,
    comfy: system.comfyui_version,
    python: system.python_version,
    pytorch: system.pytorch_version,
    root,
    weights,
  });
  console.log("Complete review.json before comparing pairs in", dir);
});
