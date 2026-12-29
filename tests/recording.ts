import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { test } from "@playwright/test";
export function recording(format: string, duration = 1, frequency = 440) {
  const file = test.info().outputPath(`sample.${format}`);
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=${frequency}:duration=${duration}`,
      "-ar",
      "16000",
      file,
    ],
    { windowsHide: true, timeout: 60000 },
  );
  return {
    name: `sample.${format}`,
    mimeType: "application/octet-stream",
    buffer: readFileSync(file),
  };
}
