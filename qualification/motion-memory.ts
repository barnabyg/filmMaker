import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import { sample } from "./h3-protocol.ts";

const run = promisify(execFile);
// ComfyUI's allocator can miss a separate vision process on Windows.
// The dedicated launcher selects the workstation's first NVIDIA device.
export async function monitor(
  backend: string,
  stats: { samples: number; peakVramBytes: number },
  signal: AbortSignal,
) {
  if (process.env.FILMMAKER_MOTION_DEVICE !== "nvidia:0")
    return sample(backend, stats, signal);
  while (!signal.aborted) {
    try {
      const { stdout } = await run(
        "nvidia-smi",
        ["-i", "0", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
        { timeout: 15000, windowsHide: true, signal },
      );
      const mib = Number(stdout.trim());
      if (Number.isFinite(mib) && mib > 0) {
        stats.samples++;
        stats.peakVramBytes = Math.max(stats.peakVramBytes, mib * 1024 ** 2);
      }
    } catch {
      /* Missing samples are counted separately from measured usage. */
    }
    await sleep(1000, undefined, { signal }).catch(() => {});
  }
}
export function source() {
  return process.env.FILMMAKER_MOTION_DEVICE === "nvidia:0"
    ? "nvidia:0"
    : "generator";
}
