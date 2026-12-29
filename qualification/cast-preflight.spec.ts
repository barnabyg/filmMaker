import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import opening from "../profiles/wan-opening-v1.json" with { type: "json" };

import { backend, referenceGraph } from "../server/generator.ts";
import { referencePresets } from "../shared/opening.ts";
import { get } from "./first-cut.ts";
import { configuredPortable } from "./local-studio.ts";

// Read-only. A matching node name alone cannot qualify a new still model.
test("inspect local two-portrait still candidates and Wan opening", async () => {
  const info = test.info();
  test.setTimeout(180000);
  expect(backend).toBe("http://127.0.0.1:8189");
  const portable = await configuredPortable();
  // The production capability checker opens the project store on import.
  const previousLibrary = process.env.FILMMAKER_LIBRARY;
  process.env.FILMMAKER_LIBRARY = info.outputPath("library");
  const { inventory, installedFiles, checkGraph } = await import(
    "../server/capabilities.ts"
  );
  if (previousLibrary === undefined) delete process.env.FILMMAKER_LIBRARY;
  else process.env.FILMMAKER_LIBRARY = previousLibrary;
  const [nodes, { system, devices }] = await Promise.all([
    inventory(),
    get<{
      system: { comfyui_version: string; pytorch_version: string };
      devices: { name: string; vram_total: number }[];
    }>(`${backend}/system_stats`),
  ]);
  const still = referenceGraph(
    "Two adults face each other at a station café table.",
    3417,
    "preflight",
    referencePresets[0],
  );
  const inputs = [
    "TextEncodeQwenImageEditPlus",
    "TextEncodeZImageOmni",
    "WanImageToVideo",
    "MiniMaxH3ReferenceToVideo",
  ].map((name) => {
    const spec = nodes[name]?.input;
    return {
      name,
      fields: spec ? Object.keys({ ...spec.required, ...spec.optional }) : null,
    };
  });
  const evidence = {
    backend,
    portable,
    comfyUI: system.comfyui_version,
    pytorch: system.pytorch_version,
    devices: devices.map(({ name, vram_total }) => ({ name, vram_total })),
    inputs,
    diffusion: installedFiles(nodes, "UNETLoader", "unet_name"),
    checkpoints: installedFiles(nodes, "CheckpointLoaderSimple", "ckpt_name"),
    encoders: installedFiles(nodes, "CLIPLoader", "clip_name"),
    vision: installedFiles(nodes, "CLIPVisionLoader", "clip_name"),
    vaes: installedFiles(nodes, "VAELoader", "vae_name"),
    adapters: installedFiles(nodes, "LoraLoaderModelOnly", "lora_name"),
    still,
    opening,
  };
  const file = info.outputPath("inventory.json");
  await writeFile(file, JSON.stringify(evidence, null, 2));
  console.log(
    "Compare local models and inputs with docs/cast-preflight.md:",
    file,
  );
  checkGraph(still, nodes, []);
  checkGraph(opening, nodes, []);
  expect(
    Object.values(still).filter((node) => node.class_type === "LoadImage"),
  ).toHaveLength(0);
  expect(opening["7"].inputs.start_image).toEqual(["15", 0]);
  expect(nodes.WanImageToVideo.input?.optional?.start_image?.[0]).toBe("IMAGE");
});
