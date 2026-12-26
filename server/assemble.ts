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
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import { fitsSource, cutTimeline, type Cut } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";
import { inspectMedia } from "./media.ts";
import { mixFilters } from "./mix.ts";
import { ambienceSource } from "../shared/audio.ts";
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
// A browser seeking native footage by time can show a different frame from
// FFmpeg's fps filter. Cache one small, seekable preview per take/export rate
// so moving the in-point or looping a join never needs another encode.
const previews = new Map<string, Promise<string>>();
export async function previewPath(take: Take, fps: number) {
  const source = takePath(take);
  if (take.media?.fps === fps) return source;
  const target = `${source}.${fps}.mp4`;
  if (existsSync(target)) return target;
  const active = previews.get(target);
  if (active) return active;
  const pending = (async () => {
    const temp = `${target}.part`;
    try {
      await ffmpeg(
        [
          "-y",
          "-i",
          source,
          "-map",
          "0:v:0",
          "-map",
          "0:a:0?",
          "-vf",
          `fps=${fps},scale=w='min(640,iw)':h=-2,setsar=1`,
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-af",
          "aresample=48000,asetpts=PTS-STARTPTS",
          "-f",
          "mp4",
          temp,
        ],
        path.dirname(source),
      );
      await rename(temp, target);
      return target;
    } finally {
      previews.delete(target);
      await rm(temp, { force: true });
    }
  })();
  previews.set(target, pending);
  return pending;
}

// A lingering encoder or indexer can lock a file after an interrupted build.
// Cleanup runs separately so it cannot delay or invalidate a verified export.
async function discardBuild(directory: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      await rm(directory, { recursive: true, force: true });
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (
        attempt > 8 ||
        !["EPERM", "EBUSY", "EACCES", "ENOTEMPTY"].includes(code)
      ) {
        console.error(
          "Could not remove temporary film directory",
          directory,
          error,
        );
        return;
      }
      await sleep(attempt * 250);
    }
  }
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
  for (const entry of abandoned)
    void discardBuild(path.join(directory, entry.name));
  // The final rename follows verification. A crash between rename and the
  // database update can therefore reuse the already published cut.
  if (existsSync(target)) {
    return verify(target);
  }
  const workspace = await mkdtemp(path.join(directory, `build-${cut.id}-`));
  try {
    const manifest: string[] = [];
    for (const [index, take] of takes.entries()) {
      const { startFrame, sourceStart, sourceEnd, offset, endFrame } =
        timeline[index];
      const frameCount = endFrame - startFrame;
      const duration = frameCount / fps;
      if (frameCount < 1)
        throw Error(`Shot ${index + 1} must keep at least one export frame.`);
      if (!take.media || !fitsSource(take.media, fps, timeline[index]))
        throw Error(`Shot ${index + 1} is shorter than its cut duration.`);
      const input = ["-i", takePath(take)];
      const sound = take.media.streams.includes("audio");
      const shotId = cut.board.shots[index].id;
      const source = cut.mix?.[shotId]?.carryFrom;
      let audioStart = sourceStart;
      if (source) {
        const donor = takes[index - 1];
        const range = ambienceSource(cut, index, donor?.media, take.media);
        if (!range || range.id !== source)
          throw Error(
            `Shot ${index + 1} no longer has continuous ambience. Reset its sound before changing the selection.`,
          );
        input.push("-i", takePath(donor));
        audioStart = range.start;
      } else if (!sound)
        input.push("-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo");
      const file = `shot-${index}.mov`;
      const video = [
        `fps=${fps}`,
        `scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`,
        "setsar=1",
        ...(offset ? [] : ["tpad=stop_mode=clone:stop_duration=1"]),
        `trim=start_frame=${sourceStart}:end_frame=${sourceEnd}`,
        "setpts=PTS-STARTPTS",
      ].join(",");
      const firstSample = Math.round((audioStart * 48000) / fps);
      const sampleCount =
        Math.round((endFrame * 48000) / fps) -
        Math.round((startFrame * 48000) / fps);
      const audio = [
        `aresample=48000,apad,atrim=start_sample=${firstSample}:end_sample=${firstSample + sampleCount},asetpts=PTS-STARTPTS`,
        ...mixFilters(cut, index, sampleCount),
      ].join(",");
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
    return media;
  } finally {
    void discardBuild(workspace);
  }
}
