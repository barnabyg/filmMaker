import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cutTimeline, type Cut } from "../shared/film.ts";
import {
  visualChecks,
  visualVersion,
  type VisualCheck,
  type VisualFrame,
  type VisualReview,
} from "../shared/visual-review.ts";
import { filmPath } from "./assemble.ts";
import { assessPicture } from "./local-vision.ts";

const run = promisify(execFile);
async function decode(
  file: string,
  filter: string,
  format: string[],
  timeout: number,
) {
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
      filter,
      "-fps_mode",
      "passthrough",
      ...format,
      "pipe:1",
    ],
    {
      timeout,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
      encoding: "buffer",
    },
  );
  return stdout;
}

// Compare small luma grids inside each shot. A hard cut must never win
// the search for the strongest movement in the following shot.
const pixels = 16 * 10;
function samples(luma: Buffer, start: number, end: number) {
  // Sample evenly even when a camera move dominates the motion peak.
  const frames = new Set([start, end - 1]);
  for (let k = 1; k < 4; k++)
    frames.add(start + Math.floor((k * (end - start)) / 4));
  let peak = start,
    largest = 0;
  for (let n = start + 1; n < end; n++) {
    let change = 0;
    for (let k = n * pixels; k < (n + 1) * pixels; k++)
      change += Math.abs(luma[k] - luma[k - pixels]);
    if (change > largest) {
      peak = n;
      largest = change;
    }
  }
  if (largest > 0) {
    for (let n = Math.max(start, peak - 2); n < Math.min(end, peak + 2); n++)
      frames.add(n);
  }
  return [...frames].sort((a, b) => a - b);
}

async function sampleCut(cut: Cut, file: string, timeout: number) {
  const timeline = cutTimeline(cut);
  if (!timeline.length || timeline.some((s) => s.endFrame <= s.startFrame))
    throw Error("Empty visual interval.");
  const luma = await decode(
    file,
    "scale=16:10,format=gray",
    ["-f", "rawvideo"],
    timeout,
  );
  if (luma.length !== pixels * (timeline.at(-1)?.endFrame ?? 0))
    throw Error("Frame count differs from the selected cut.");
  const shots = timeline.map((s) => samples(luma, s.startFrame, s.endFrame));
  const selection = shots
    .flat()
    .map((n) => `eq(n\\,${n})`)
    .join("+");
  const images = await decode(
    file,
    `select=${selection},scale=416:416:force_original_aspect_ratio=decrease:force_divisible_by=2`,
    ["-c:v", "mjpeg", "-q:v", "4", "-f", "image2pipe"],
    timeout,
  );
  let start = 0;
  const marker = Buffer.from([0xff, 0xd9]);
  return shots.map((frames) =>
    frames.map((frame): VisualFrame => {
      const end = images.indexOf(marker, start);
      if (end < 0) throw Error("Missing evidence frame.");
      const jpeg = images.toString("base64", start, end + 2);
      start = end + 2;
      return { frame, jpeg };
    }),
  );
}

export async function inspectPicture(cut: Cut): Promise<VisualReview> {
  return assessVisual(cut, filmPath(cut));
}

export async function assessVisual(
  cut: Cut,
  file: string,
  decodeTimeout = 600000,
): Promise<VisualReview> {
  const identity = {
    status: "needs-attention",
    cutId: cut.id,
    score: { verdict: "inconclusive", evaluator: visualVersion },
  } as const;
  let shots: VisualFrame[][];
  try {
    shots = await sampleCut(cut, file, decodeTimeout);
  } catch {
    return {
      ...identity,
      shots: [],
      issue:
        "Technical check failed. Could not decode the selected frames. Check the exported MP4 and FFmpeg.",
    };
  }
  const unavailable = (frame: number): VisualCheck => ({
    verdict: "inconclusive",
    status: "uncertain",
    frame,
    observation: "No validated observation available.",
  });
  const missing = (frames: VisualFrame[], i: number) => ({
    shot: unavailable(frames[0].frame),
    join: i ? unavailable(frames[0].frame) : undefined,
  });
  try {
    const result = await assessPicture(cut, shots);
    const assessments = shots.map(
      (frames, i) => result.assessments[i] ?? missing(frames, i),
    );
    const checks = visualChecks(assessments);
    const verdict = checks.some((check) => check.verdict === "fail")
      ? "fail"
      : !result.issue &&
          shots.length &&
          checks.length === 2 * shots.length - 1 &&
          checks.every((check) => check.verdict === "pass")
        ? "pass"
        : "inconclusive";
    return {
      cutId: cut.id,
      shots,
      ...result,
      assessments,
      status: verdict === "pass" ? "scored" : "needs-attention",
      score: {
        verdict,
        evaluator: `${visualVersion}/${result.model}/${result.digest}`,
      },
    };
  } catch (error) {
    return {
      ...identity,
      shots,
      assessments: shots.map(missing),
      issue: `Visual evaluation unavailable. ${(error as Error).message} Check the frames and play the cut.`,
    };
  }
}
