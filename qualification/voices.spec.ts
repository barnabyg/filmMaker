import { configuredPortable } from "./local-studio.ts";
import { test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { qualifyVoices } from "./voices.ts";
test("The missing ticket", async ({ page }, info) => {
  test.setTimeout(90 * 60 * 1000);
  const run = process.env.FILMMAKER_VOICE_RUN;
  if (!run || process.env.COMFYUI_URL !== "http://127.0.0.1:8189")
    throw Error("Run scripts/qualify-voices.ps1");
  await qualifyVoices(
    page,
    info,
    process.env.COMFYUI_URL,
    [
      await readFile(join(run, "Hazel.wav")),
      await readFile(join(run, "Zira.wav")),
    ],
    75 * 60 * 1000,
    await configuredPortable(),
  );
});
