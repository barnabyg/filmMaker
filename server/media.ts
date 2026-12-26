import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Media, Take } from "../shared/types.ts";
import { h3Profile } from "../shared/h3.ts";

export function nativeMediaProblem(
  take: Take,
  { width, height }: Pick<Media, "width" | "height"> = take.settings,
) {
  const { settings, media } = take;
  const { frames, fps } = settings;
  const audio = take.profile === h3Profile.id;
  if (
    settings.width !== width ||
    settings.height !== height ||
    media?.width !== width ||
    media.height !== height ||
    media.frames !== frames ||
    media.fps !== fps ||
    Math.abs(media.duration - frames / fps) > 1 / fps ||
    media.streams.includes("audio") !== audio
  )
    return `Expected native footage at ${width} × ${height}, ${frames} frames at ${fps} fps ${audio ? "with" : "without"} audio. Received ${media?.width} × ${media?.height}, ${media?.frames} frames at ${media?.fps} fps, ${media?.duration} s (${media?.streams.join(", ")}).`;
}
const run = promisify(execFile);
async function exec(
  program: string,
  args: string[],
  options: { timeout: number },
) {
  try {
    return await run(program, args, options);
  } catch (error) {
    const details = error as NodeJS.ErrnoException & { stderr?: string };
    if (details.code === "ENOENT")
      throw Error(`Install FFmpeg and make ${program} available on PATH.`);
    throw Error(
      `Could not decode the generated MP4. ${details.stderr?.trim().slice(-600) ?? details.message}`,
    );
  }
}
export async function extractFrame(
  file: string,
  frame: number,
): Promise<Buffer> {
  const { stdout } = await run(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      "-i",
      file,
      "-map",
      "0:v:0",
      "-vf",
      `select=eq(n\\,${frame})`,
      "-frames:v",
      "1",
      "-f",
      "image2pipe",
      "-c:v",
      "png",
      "pipe:1",
    ],
    {
      timeout: 600000,
      maxBuffer: 64 * 1024 * 1024,
      encoding: "buffer",
      windowsHide: true,
    },
  );
  if (!stdout.length) throw Error("Frame is outside the available footage.");
  return stdout;
}
export async function inspectMedia(file: string): Promise<Media> {
  const { stdout } = await exec(
    "ffprobe",
    ["-v", "error", "-show_streams", "-show_format", "-of", "json", file],
    { timeout: 120000 },
  );
  const probe = JSON.parse(stdout) as {
    streams: {
      codec_type: string;
      width?: number;
      height?: number;
      nb_frames?: string;
      avg_frame_rate?: string;
    }[];
    format: { duration: string; format_name: string };
  };
  const video = probe.streams.find((stream) => stream.codec_type === "video");
  const duration = Number(probe.format.duration);
  if (
    !probe.format.format_name.split(",").includes("mp4") ||
    !video?.width ||
    !video.height ||
    !Number.isFinite(duration) ||
    duration <= 0
  )
    throw Error("Expected a playable MP4 video stream");
  // Fragmented MP4s can lack nb_frames and have audio beyond the last
  // picture. Count actual frames during the existing full decode.
  const decoded = await exec(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      "-i",
      file,
      "-map",
      "0:v:0",
      "-map",
      "0:a?",
      "-fps_mode",
      "passthrough",
      "-progress",
      "pipe:1",
      "-f",
      "null",
      "-",
    ],
    { timeout: 600000 },
  );
  const [rate, base] = (video.avg_frame_rate ?? "").split("/").map(Number);
  return {
    frames:
      Number([...decoded.stdout.matchAll(/^frame=(\d+)/gm)].at(-1)?.[1]) ||
      Number(video.nb_frames) ||
      undefined,
    fps: base ? rate / base : undefined,
    duration,
    width: video.width,
    height: video.height,
    streams: probe.streams.map((stream) => stream.codec_type),
  };
}
