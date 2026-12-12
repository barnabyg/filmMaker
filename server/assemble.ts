import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { cutTimeline, type Cut } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";
import { inspectMedia } from "./media.ts";
import { library } from "./store.ts";
import { takePath } from "./takes.ts";
const run = promisify(execFile);
export const filmPath = (cut: Pick<Cut, "projectId" | "id">) =>
  path.join(library, cut.projectId, "exports", `cut-${cut.id}.mp4`);
async function ffmpeg(args: string[], cwd: string) {
  await run(
    "ffmpeg",
    ["-nostdin", "-hide_banner", "-loglevel", "error", "-xerror", ...args],
    { cwd, timeout: 60 * 60 * 1000, windowsHide: true },
  );
}
export async function assemble(cut: Cut, takes: Take[]) {
  const { width, height, fps } = cut.settings;
  const target = filmPath(cut);
  const directory = path.dirname(target);
  await mkdir(directory, { recursive: true });
  const timeline = cutTimeline(cut);
  const endFrame = timeline.at(-1)?.endFrame ?? 0;
  async function verify(result: string) {
    const media = await inspectMedia(result);
    if (
      media.width !== width ||
      media.height !== height ||
      media.frames !== endFrame ||
      media.fps !== fps ||
      !media.streams.includes("audio") ||
      Math.abs(media.duration - endFrame / fps) > 1 / fps
    )
      throw Error("The encoded film does not match the frozen cut.");

    return media;
  }
  const abandoned = (await readdir(directory, { withFileTypes: true })).filter(
    (entry) =>
      entry.isDirectory() &&
      new RegExp(`^build-${cut.id}-[a-zA-Z0-9]{6}$`).test(entry.name),
  );
  async function cleanAbandoned() {
    for (const entry of abandoned)
      await rm(path.join(directory, entry.name), {
        recursive: true,
        force: true,
        maxRetries: 8,
        retryDelay: 250,
      });
  }
  // The final rename follows verification. A crash between rename and the
  // database update can therefore reuse the already published cut.
  if (existsSync(target)) {
    const media = await verify(target);
    await cleanAbandoned();
    return media;
  }
  const workspace = await mkdtemp(path.join(directory, `build-${cut.id}-`));
  try {
    const manifest: string[] = [];
    for (const [index, take] of takes.entries()) {
      const { startFrame, head, endFrame } = timeline[index];
      const frameCount = endFrame - startFrame;
      const duration = frameCount / fps;
      if (frameCount < 1)
        throw Error(`Shot ${index + 1} must keep at least one export frame.`);
      if (!take.media || take.media.duration + 1 / fps < head / fps + duration)
        throw Error(`Shot ${index + 1} is shorter than its cut duration.`);
      const input = ["-i", takePath(take)];
      const sound = take.media.streams.includes("audio");
      if (!sound) input.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
      const file = `shot-${index}.mov`;
      const video = [
        `fps=${fps}`,
        `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
        "setsar=1",
        "tpad=stop_mode=clone:stop_duration=1",
        `trim=start_frame=${head}:end_frame=${head + frameCount}`,
        "setpts=PTS-STARTPTS",
      ].join(",");
      const audio = `aresample=48000,apad,atrim=start_sample=${Math.round((head * 48000) / fps)}:end_sample=${Math.round((head * 48000) / fps) + Math.round((endFrame * 48000) / fps) - Math.round((startFrame * 48000) / fps)},asetpts=PTS-STARTPTS`;
      // PCM intermediates avoid inserting AAC encoder delay at each join.
      await ffmpeg(
        [
          ...input,
          "-map",
          "0:v:0",
          "-map",
          sound ? "0:a:0" : "1:a:0",
          "-vf",
          video,
          "-af",
          audio,
          "-c:v",
          "libx264",
          "-r",
          String(fps),
          "-fps_mode",
          "cfr",
          "-video_track_timescale",
          String(fps),
          "-pix_fmt",
          "yuv420p",
          "-bf",
          "0",
          "-c:a",
          "pcm_s16le",
          "-ac",
          "2",
          file,
        ],
        workspace,
      );
      manifest.push(`file '${file}'`, `duration ${duration.toFixed(9)}`);
    }
    await writeFile(
      path.join(workspace, "shots.ffconcat"),
      `${manifest.join("\n")}\n`,
    );
    await ffmpeg(
      [
        "-f",
        "concat",
        "-safe",
        "1",
        "-i",
        "shots.ffconcat",
        "-map",
        "0:v:0",
        "-map",
        "0:a:0",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-video_track_timescale",
        String(fps),
        "-movflags",
        "+faststart",
        "film.mp4",
      ],
      workspace,
    );
    const result = path.join(workspace, "film.mp4");
    const media = await verify(result);
    await rename(result, target);
    await cleanAbandoned();
    return media;
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}
