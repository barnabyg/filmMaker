import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

// Only run.bat sessions that opened without a usable folder opt in.
// Once connected, never switch installations underneath a render.
let connection: { portable: string; ready: Promise<void> } | undefined;

export async function connectOnSave(portable: string) {
  if (process.env.FILMMAKER_START_COMFYUI !== "1") return false;
  if (!connection) {
    const child = spawn(
      "pwsh.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        fileURLToPath(
          new URL("../scripts/connect-comfyui.ps1", import.meta.url),
        ),
        portable,
      ],
      { stdio: ["ignore", "pipe", "inherit"] },
    );
    const ready = new Promise<void>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", () => {
        connection = undefined;
        reject(Error("ComfyUI startup failed."));
      });
      createInterface({ input: child.stdout }).on("line", (line) => {
        if (line === "filmMaker: ComfyUI ready") resolve();
        else console.log(line);
      });
    });
    connection = { portable, ready };
  }
  if (connection.portable !== portable) return false;
  await connection.ready;
  return true;
}
