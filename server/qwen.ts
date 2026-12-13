import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, writeFile, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { backend, freeGenerator } from "./generator.ts";
import { InputError } from "./http.ts";
import type { GpuActivity } from "../shared/configuration.ts";

const directory = "D:/kobold";
const preset = "qwen4-35B-A3B.kcpps";
const modelName = "Qwen4-35B-A3B-Uncensored-Q4_K_M";
const executable = path.join(directory, "koboldcpp.exe");
export const managedQwen =
  process.platform === "win32" &&
  backend === "http://127.0.0.1:8189" &&
  Number(process.env.KOBOLDCPP_PORT ?? 5001) === 5001 &&
  process.env.FILMMAKER_MANAGE_QWEN !== "0" &&
  existsSync(path.join(directory, preset)) &&
  existsSync(executable);

async function loadedModel(): Promise<string | undefined> {
  try {
    const response = await fetch("http://127.0.0.1:5001/v1/models", {
      signal: AbortSignal.timeout(15000),
      redirect: "error",
    });
    const id = response.ok && (await response.json()).data[0].id;
    if (typeof id === "string" && id) return id;
  } catch (error) {
    if (
      (error as { cause?: NodeJS.ErrnoException }).cause?.code ===
      "ECONNREFUSED"
    )
      return;
  }
  throw new InputError(
    "Cannot verify the model on port 5001. Check KoboldCpp before switching GPU use.",
  );
}

async function startQwen() {
  const config = JSON.parse(
    (await readFile(path.join(directory, preset), "utf8")).replace(
      /^\uFEFF/,
      "",
    ),
  );
  if (
    Number(config.port) !== 5001 ||
    path.resolve(config.model_param) !==
      path.resolve(directory, `${modelName}.gguf`)
  )
    throw new InputError(
      "Check the Qwen4 preset model and port before planning.",
    );
  const temp = await mkdtemp(path.join(tmpdir(), "filmMaker-"));
  const file = path.join(temp, preset);
  try {
    await writeFile(
      file,
      JSON.stringify({ ...config, launch: false, host: "127.0.0.1" }),
    );
    const child = spawn(
      executable,
      ["--config", file, "--mmprojcpu", "--quantkv", "0"],
      {
        cwd: directory,
        windowsHide: true,
        stdio: "ignore",
        env: {
          ...process.env,
          OPENAI_API_KEY: undefined,
          FILMMAKER_PLANNER_API_KEY: undefined,
        },
      },
    );
    await once(child, "spawn");
    child.unref();
    const deadline = Date.now() + 300000;
    while (Date.now() < deadline && child.exitCode === null) {
      await sleep(500);
      if (
        (await loadedModel().catch(() => undefined)) ===
        `koboldcpp/${modelName}`
      )
        return;
    }
    if (child.exitCode === null && child.pid)
      await promisify(execFile)(
        "taskkill.exe",
        ["/T", "/F", "/PID", String(child.pid)],
        { windowsHide: true, timeout: 30000 },
      );
    throw new InputError(
      "KoboldCpp failed to load Qwen4. Check the preset and available GPU memory.",
    );
  } finally {
    await unlink(file).catch(() => undefined);
    await rmdir(temp);
  }
}

async function control(action: "Start" | "Stop") {
  if (action === "Start") return startQwen();
  try {
    await promisify(execFile)(
      "pwsh.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        fileURLToPath(new URL("../scripts/qwen.ps1", import.meta.url)),
      ],
      { windowsHide: true, timeout: 7 * 60 * 1000 },
    );
  } catch (error) {
    const detail = (error as { stderr?: string }).stderr?.trim();
    throw new InputError(
      detail || `Could not ${action.toLowerCase()} Qwen4. Check KoboldCpp.`,
    );
  }
}

// The take worker is serial. Reserve the GPU across both attempts of a plan
// so a render cannot close KoboldCpp between validation and repair.
export class QwenHandoff {
  private activity: GpuActivity = { phase: "idle" };
  private readonly listeners = new Set<(activity: GpuActivity) => void>();

  subscribe(listener: (activity: GpuActivity) => void) {
    this.listeners.add(listener);
    listener(this.activity);
    return () => this.listeners.delete(listener);
  }

  private publish(activity: GpuActivity) {
    this.activity = activity;
    for (const listener of this.listeners) listener(activity);
  }

  private planning?: Promise<unknown>;
  private readonly model: typeof loadedModel;
  private readonly change: typeof control;
  private readonly free: typeof freeGenerator;

  constructor(model = loadedModel, change = control, free = freeGenerator) {
    this.model = model;
    this.change = change;
    this.free = free;
  }

  async plan<T>(rendering: boolean, run: () => Promise<T>): Promise<T> {
    if (rendering)
      throw new InputError(
        "Wait for rendering to finish before planning with Qwen4.",
      );
    if (this.planning)
      throw new InputError("A local plan is already in progress.");
    const task = this.prepare().then(run);
    this.planning = task;
    try {
      return await task;
    } finally {
      this.planning = undefined;
    }
  }

  private async prepare() {
    if (await this.model()) return;
    try {
      this.publish({ phase: "releasing" });
      await this.free();
      this.publish({ phase: "loading" });
      await this.change("Start");
    } finally {
      this.publish({ phase: "idle" });
    }
  }

  async beforeSubmit(takeId: string) {
    await this.planning?.catch(() => undefined);
    if ((await this.model()) !== `koboldcpp/${modelName}`) return;
    try {
      this.publish({ phase: "unloading", takeId });
      await this.change("Stop");
    } finally {
      this.publish({ phase: "idle" });
    }
  }
}

export const qwen = managedQwen ? new QwenHandoff() : undefined;
