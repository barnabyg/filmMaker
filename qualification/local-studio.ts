import { mkdir, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { qwen } from "../server/workstation.ts";
import { configuration } from "../server/configuration.ts";
import type { PlannerConfiguration } from "../shared/configuration.ts";
import { get } from "./first-cut.ts";

const backend = "http://127.0.0.1:8189";
const kobold = { ...qwen, manage: true };

// A planner failure before the next render bypasses the normal GPU handoff.
// Only release an idle listener launched by this isolated studio.
export async function releaseStudyPlanner(pid?: number) {
  if (!pid || process.platform !== "win32") return;
  await promisify(execFile)(
    "pwsh.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      fileURLToPath(new URL("../scripts/qwen.ps1", import.meta.url)),
      "-Directory",
      kobold.directory,
      "-PresetName",
      kobold.preset,
      "-Port",
      String(kobold.port),
      "-StudioPid",
      String(pid),
    ],
    { windowsHide: true, timeout: 180000 },
  );
}

export async function configuredPortable() {
  const { portable, problem } = await configuration();
  if (!portable || problem)
    throw Error(
      problem ||
        "Set the ComfyUI portable folder in Configuration before qualifying.",
    );
  return portable;
}

export async function requireManagedPlanner(url: string) {
  const config = await get<PlannerConfiguration>(
    `${url}/api/configuration/planner`,
  );
  if (
    config.provider !== "local" ||
    !config.managedQwen ||
    config.localModel ||
    config.qwenState !== "unloaded"
  )
    throw Error(
      "Use local managed Qwen4 and leave its port free before starting.",
    );
}

export async function dedicatedGenerator() {
  if (
    process.platform !== "win32" ||
    process.env.COMFYUI_URL !== backend ||
    process.env.FILMMAKER_MANAGE_QWEN !== "1"
  )
    throw Error(
      "Use the dedicated Windows generator at " +
        backend +
        " with managed Qwen4 enabled.",
    );
  const { devices, system } = await get<{
    devices: { name: string; vram_total: number }[];
    system: { comfyui_version: string };
  }>(`${backend}/system_stats`);
  if (
    !devices[0]?.name.includes("RTX 3090") ||
    !devices[0].vram_total ||
    !system.comfyui_version
  )
    throw Error("Expected the RTX 3090 and ComfyUI version information.");
  const queue = await get<{
    queue_running: unknown[];
    queue_pending: unknown[];
  }>(`${backend}/queue`);
  if (queue.queue_running.length || queue.queue_pending.length)
    throw Error("Wait for the dedicated generator to become idle.");
  return {
    backend,
    devices,
    system: { comfyui_version: system.comfyui_version },
    node: process.version,
    kobold,
    portable: await configuredPortable(),
  };
}

export async function prepareLocalLibrary(library: string) {
  const config = path.join(library, "filmMaker");
  await mkdir(config, { recursive: true });
  for (const [file, value] of [
    ["kobold.json", JSON.stringify(kobold)],
    ["planner.txt", "local"],
    ["portable.txt", await configuredPortable()],
  ]) {
    await writeFile(path.join(config, file), value, { flag: "wx" });
  }
}
