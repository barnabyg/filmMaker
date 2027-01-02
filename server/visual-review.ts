import { identityVersion } from "../shared/identity.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cutTimeline, type Cut } from "../shared/film.ts";
import {
  visualChecks,
  visualVersion,
  type MotionEvidence,
  type VisualCheck,
  type VisualFrame,
  type VisualReview,
} from "../shared/visual-review.ts";
import { filmPath } from "./assemble.ts";
import { assessPicture, inspectFrames } from "./local-vision.ts";
import { orderReview } from "./order-review.ts";
import { reviewScore } from "../shared/review-score.ts";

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
// Compare every grid cell to the opening frame. Tiny changes can be codec
// noise, while small or colour-only actions can escape this coarse check.
function nearlyUnchanged(luma: Buffer, start: number, end: number) {
  for (let n = start + 1; n < end; n++) {
    for (let k = 0; k < pixels; k++) {
      if (Math.abs(luma[start * pixels + k] - luma[n * pixels + k]) > 2)
        return false;
    }
  }
  return true;
}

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

export async function sampleCut(
  cut: Cut,
  file: string,
  timeout: number,
  source?: { frames: number; checkpoints: number[] },
) {
  const timeline = cutTimeline(cut);
  if (!timeline.length || timeline.some((s) => s.endFrame <= s.startFrame))
    throw Error("Empty visual interval.");
  const luma = await decode(
    file,
    "scale=16:10,format=gray",
    ["-f", "rawvideo"],
    timeout,
  );
  const end = timeline.at(-1)?.endFrame ?? 0;
  if (
    luma.length !== pixels * (source?.frames ?? end) ||
    (source && (source.frames < end || timeline.length !== 1))
  )
    throw Error("Frame count differs from the selected cut.");
  const shots = timeline.map((s) => samples(luma, s.startFrame, s.endFrame));
  if (source) {
    if (
      source.checkpoints.some((n) => !Number.isInteger(n) || n < 0 || n >= end)
    )
      throw Error("Invalid evidence checkpoint.");
    shots[0] = [...new Set([...shots[0], ...source.checkpoints])].sort(
      (a, b) => a - b,
    );
  }
  const motion = timeline.map(({ startFrame, endFrame }, i) => ({
    still: nearlyUnchanged(luma, startFrame, endFrame),
    unchangedJoin: i
      ? nearlyUnchanged(luma, startFrame - 1, startFrame + 1)
      : undefined,
  }));
  return { shots: await readFrames(file, shots, timeout, 416), motion };
}

// Each list must be strictly chronological, including across shot boundaries.
export async function readFrames(
  file: string,
  shots: number[][],
  timeout: number,
  size: number,
  region?: "left" | "right",
  exportFps?: number,
) {
  const numbers = shots.flat();
  if (
    !numbers.length ||
    numbers.some(
      (n, i) =>
        !Number.isSafeInteger(n) || n < 0 || (i > 0 && n <= numbers[i - 1]),
    )
  )
    throw Error("Invalid frame selection.");
  const selection = shots
    .flat()
    .map((n) => `eq(n\\,${n})`)
    .join("+");
  // Overlap both views so a vessel near the centre is not cut in half.
  const crop = region
    ? `crop=iw*0.6:ih*0.65:${region === "left" ? "0" : "iw-ow"}:(ih-oh)/2,`
    : "";
  const images = await decode(
    file,
    `${exportFps ? `fps=${exportFps},` : ""}select=${selection},${crop}scale=${size}:${size}:force_original_aspect_ratio=decrease:force_divisible_by=2`,
    ["-c:v", "mjpeg", "-q:v", "4", "-f", "image2pipe"],
    timeout,
  );
  let start = 0;
  const marker = Buffer.from([0xff, 0xd9]);
  const sampled = shots.map((frames) =>
    frames.map((frame): VisualFrame => {
      const end = images.indexOf(marker, start);
      if (end < 0) throw Error("Missing evidence frame.");
      const jpeg = images.toString("base64", start, end + 2);
      start = end + 2;
      return { frame, jpeg };
    }),
  );
  return sampled;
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
  let motion: MotionEvidence[];
  try {
    ({ shots, motion } = await sampleCut(cut, file, decodeTimeout));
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
    unavailable: true,
    observation: "No validated observation available.",
  });
  const missing = (frames: VisualFrame[], i: number) => ({
    shot: unavailable(frames[0].frame),
    join: i ? unavailable(frames[0].frame) : undefined,
  });
  const order = orderReview(cut, shots);
  try {
    const result = await assessPicture(cut, shots, motion);
    const assessments = shots.map(
      (frames, i) => result.assessments[i] ?? missing(frames, i),
    );
    if (order.requests.length && !result.issue) {
      try {
        const review = await inspectFrames(order.requests, "observation");
        if (review.digest !== result.digest)
          throw Error("Vision weights changed during screen order checks.");
        order.apply(assessments, review.assessments);
        result.issue = review.issue;
      } catch (error) {
        result.issue = String(error);
        order.apply(assessments);
      }
    } else order.apply(assessments);
    const checks = visualChecks(assessments);
    const identities = assessments.reduce(
      (n, a) => n + (a.identities?.length ?? 0),
      0,
    );
    const expected =
      2 * shots.length -
      1 +
      identities +
      order.requests.length +
      assessments.filter((a) => a.orderJoin).length;
    const version = [
      visualVersion,
      identities && identityVersion,
      order.requests.length && "order@2",
    ]
      .filter(Boolean)
      .join("+");
    return {
      cutId: cut.id,
      shots,
      ...result,
      motion,
      assessments,
      ...reviewScore(
        `${version}/${result.model}/${result.digest}`,
        checks,
        !result.issue && checks.length === expected,
      ),
    };
  } catch (error) {
    const assessments = shots.map(missing);
    order.apply(assessments);
    return {
      ...identity,
      shots,
      motion,
      assessments,
      issue: `Visual evaluation unavailable. ${(error as Error).message} Check the frames and play the cut.`,
    };
  }
}
