import type { TestInfo } from "@playwright/test";
import { mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";

// Deep study libraries can exceed Windows path limits under a full test title.
// Keep Playwright's cleanup and leave a pointer with the named diagnostics.
export async function qualificationWorkspace(info: TestInfo) {
  const pointer = info.outputPath("workspace.txt");
  const root = await mkdtemp(path.join(info.project.outputDir, "q-"));
  await writeFile(pointer, root);
  return root;
}

// A killed CLI can otherwise leave an FFmpeg child holding the output files.
export async function runQualification(
  args: string[],
  timeout: number,
  env: NodeJS.ProcessEnv = {},
  cwd?: string,
) {
  const windows = process.platform === "win32";
  const child = spawn(process.execPath, args, {
    cwd,
    env: {
      ...process.env,
      FILMMAKER_WHISPER_CLI: "",
      FILMMAKER_WHISPER_MODEL: "",
      FILMMAKER_MANAGE_QWEN: "0",
      COMFYUI_URL: "http://127.0.0.1:1",
      FILMMAKER_VISION_MODEL: "",
      ...env,
    },
    detached: !windows,
    windowsHide: true,
    stdio: ["ignore", "ignore", "pipe"],
  });
  let errors = "";
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  let cleanup: Promise<unknown> | undefined;
  const timer = setTimeout(() => {
    if (!child.pid || child.exitCode !== null) return;
    if (windows) {
      cleanup = promisify(execFile)(
        "taskkill.exe",
        ["/PID", String(child.pid), "/T", "/F"],
        { windowsHide: true, timeout: 30000 },
      ).catch(() => child.kill("SIGKILL"));
    } else {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }
  }, timeout);
  try {
    const [code] = await once(child, "close");
    if (code !== 0) throw Error(errors || "Qualification did not finish");
  } finally {
    clearTimeout(timer);
    await cleanup;
  }
}
