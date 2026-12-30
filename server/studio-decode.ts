import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFile, rm } from "node:fs/promises";
import { recordingFormat, decodeRecording } from "./voices.ts";
import { maxVoiceMiB } from "../shared/voice-reference.ts";
import { InputError } from "./http.ts";
export function portableFilename(s: string) {
  return !/[\\/:]/.test(s) && s !== ".." && s !== ".";
}
export async function decodeOriginal(
  media: { filename: string; mediaType: string; duration?: number },
  data: Uint8Array,
) {
  const audio = media.duration !== undefined;
  const format = audio
    ? recordingFormat(media.filename)
    : media.mediaType === "image/png"
      ? "png"
      : "jpeg";
  const file = join(tmpdir(), `filmmaker-${randomUUID()}.${format}`);
  await writeFile(file, data, { flag: "wx" });
  try {
    if (audio) {
      if (
        data.length > maxVoiceMiB * 1024 * 1024 ||
        (await decodeRecording(file, format)) !== media.duration
      )
        throw new InputError("Invalid recording size or duration.");
    } else {
      const { stderr } = await promisify(execFile)(
        "ffmpeg",
        [
          "-nostdin",
          "-v",
          "error",
          "-xerror",
          "-err_detect",
          "explode",
          "-protocol_whitelist",
          "file",
          "-max_pixels",
          "64000000",
          "-f",
          format === "png" ? "png_pipe" : "jpeg_pipe",
          "-i",
          file,
          "-frames:v",
          "1",
          "-abort_on",
          "empty_output",
          "-f",
          "null",
          "-",
        ],
        { timeout: 60000, windowsHide: true },
      );
      if (stderr) throw new InputError("Invalid image.");
    }
  } finally {
    await rm(file, { force: true });
  }
}
