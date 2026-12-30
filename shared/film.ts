import type { planningProfiles, Storyboard } from "./storyboard.ts";
import type { IntervalReview, MotionRevision } from "./intervals.ts";
import type { AudioEdit } from "./audio.ts";
import type { Availability } from "./automatic.ts";
import type { Verdict } from "./review-score.ts";
import { shotProfile, isH3Film, presetSize } from "./production.ts";
import { h3Profile, h3TakeFrames } from "./h3.ts";
import type { Continuation, Media, Take } from "./types.ts";
import type { ImageAsset } from "./opening.ts";
export interface ExportSettings {
  width: number;
  height: number;
  fps: number;
}
export const exportSettingsMessage =
  "Use a whole frame rate from 1 to 120 fps.";

export function invalidExportField(
  settings: Partial<ExportSettings> | null | undefined,
) {
  return (["width", "height", "fps"] as const).find((key) => {
    const n = settings?.[key];
    return (
      typeof n !== "number" ||
      !Number.isInteger(n) ||
      (key === "fps" ? n < 1 || n > 120 : n < 2 || n > 4096 || n % 2 !== 0)
    );
  });
}

export const defaultExport: ExportSettings = {
  width: 480,
  height: 320,
  fps: 16,
};
export function initialExport(board: Storyboard) {
  return board.filmPreset && isH3Film(board)
    ? { ...defaultExport, fps: h3Profile.settings.fps }
    : defaultExport;
}

export function aspectRatio({ width, height }: ExportSettings) {
  let a = width,
    b = height;
  while (b) [a, b] = [b, a % b];
  return { x: width / a, y: height / a };
}

export function draftFormat(board: Storyboard, target: ExportSettings) {
  if (!board.filmPreset || invalidExportField(target)) return;
  const { width, height, fps } = target;
  const preset =
    width === height ? "square" : width > height ? "wide" : "portrait";
  const size = presetSize(board, preset);
  if (!board.h3Resolution || !isH3Film(board)) return { ...size, fps };
  const limit = Math.max(size.width, size.height);
  const longest = Math.max(width, height);
  if (longest <= limit) return target;
  // Prefer an exact ratio on H3's grid. If its smallest multiple is
  // too large, align the scaled sides, keeping at least one grid cell.
  const { x, y } = aspectRatio(target);
  const multiple = Math.floor(limit / (32 * Math.max(x, y)));
  if (multiple)
    return { width: x * 32 * multiple, height: y * 32 * multiple, fps };
  const scale = Math.max(limit / longest, 32 / Math.min(width, height));
  const align = (side: number) => Math.round((side * scale) / 32) * 32;
  return { width: align(width), height: align(height), fps };
}

export interface ReferenceSubmission {
  id: string;
  subject: string;
  generated: NonNullable<ImageAsset["generated"]>;
  backend: string;
  promptId?: string;
  output?: { filename: string; subfolder: string };
}
export interface Advice {
  verdict: Verdict;
  notes: string[];
}
export interface Delivery {
  direct: boolean;
  review: boolean;
  references?: Advice & { batch: string };
  picture?: Advice;
  sound?: Advice;
}
export interface Cut {
  id: number;
  /** First-cut intent persists across preparation, video jobs and restart. */
  delivery?: Delivery;
  automatic?: {
    qualification: string;
    startedAt: number;
    acceptedAt?: number;
    cancelledAt?: number;
    peakVram?: number;
    draft?: { finishedAt: number; peakVram?: number; verdict: string };
  };
  observedMotion?: Record<string, MotionRevision>;
  repair?: {
    intervals?: IntervalReview;
    source?: number;
    ceiling: number;
    attention?: string;
    passed?: string;
    correctedPrompt?: boolean;
    decisions: {
      shot: number;
      reason: string;
      change: string;
      renders: number[];
      previous: string;
      selection: string;
      pass: "draft" | "final";
    }[];
  };
  firstCut?: {
    reference?: ReferenceSubmission;
    references?: { completed: number; total: number };
    paused?: boolean;
    stage:
      | "Planning"
      | "Preparing references"
      | "Writing prompts"
      | "Checking formats"
      | "Queued";
  };
  pass?: "draft";
  reviewDraft?: boolean;
  /** Immutable draft cut containing the approved takes, intervals and format. */
  approvedDraftId?: number;
  target?: ExportSettings;
  projectId: string;
  board: Storyboard;
  takeIds: string[];
  /** Measured H3 video lengths for the selected takes, in seconds. */
  h3Durations?: Record<string, number>;
  settings: ExportSettings;
  trims?: Record<string, { head: number; tail: number }>;
  /** Export frames into the source, before applying the shot's trims. */
  sourceOffsets?: Record<string, number>;
  /** Explicit take and interval choices are protected during automatic repair. */
  manualSelections?: string[];
  mix?: Record<string, AudioEdit>;
  compareFirst?: boolean;
  pauseRequested?: boolean;
  cancelRequested?: boolean;
  cancelledAtRevision?: number;
  failedJobId?: number;
  correctedFrom?: number;
  previousFilmId?: number;
  startedAt?: number;
  finishedAt?: number;
  peakVram?: number;
  status:
    | "preparing"
    | "rendering"
    | "assembling"
    | "review"
    | "ready"
    | "failed"
    | "cancelled";
  error?: string;
  media?: Media;
}
export interface ContinuationImpact {
  shot: number;
  title: string;
  source: number;
  consumed: Continuation;
  proposed: Continuation;
  downstream: boolean;
}
export type RepairRun = NonNullable<Cut["repair"]>;
// Drafts, their approved finals and direct finals render at the cut's own size.
export function requiresNativeMedia(cut: Cut) {
  return !!(
    cut.pass === "draft" ||
    cut.approvedDraftId ||
    cut.delivery?.direct
  );
}
export function awaitingDecision(cut?: Cut) {
  return !!(
    cut?.automatic &&
    cut.status === "review" &&
    cut.media &&
    cut.repair?.attention
  );
}
export function pendingPromotion(cut?: Cut) {
  return !!(
    cut?.automatic &&
    cut.status === "ready" &&
    cut.pass === "draft" &&
    cut.repair?.passed &&
    !cut.repair.attention
  );
}
export function remainingRenders(run: RepairRun) {
  return run.ceiling - run.decisions.flatMap((d) => d.renders).length;
}
export function remainingRetakes(
  run: RepairRun,
  pass: "draft" | "final",
  shot: number,
) {
  return (
    (pass === "draft" ? 2 : 1) -
    run.decisions.filter((d) => d.pass === pass && d.renders.includes(shot))
      .length
  );
}
export type CutSummary = Pick<
  Cut,
  "id" | "pass" | "settings" | "media" | "delivery" | "status"
> & { revision: number; removalBlocker?: string };

export interface FilmState {
  automatic?: Availability;
  correction?: {
    cutId: number;
    revision: number;
    settings: ExportSettings;
    changes: { render: boolean; reason: string }[];
  };
  unresolved?: {
    takeId: string;
    shot: number;
    revision: number;
    checking: boolean;
  };
  boardEdit?: { revision: number; affected: ContinuationImpact[] };
  affected?: ContinuationImpact[];
  latest?: Cut;
  progress?: ShotProgress[];
  current?: Cut;
  retained?: Cut;
  candidates?: Record<
    string,
    {
      id: string;
      seed: number;
      media: Media;
      draftTakeId?: string;
      voices?: Take["voices"];
    }[]
  >;
}

export type ShotProgress = Pick<
  Take,
  | "status"
  | "error"
  | "voices"
  | "lastBackendUpdate"
  | "renderStartedAt"
  | "renderFinishedAt"
> & {
  operation?: string;
  step?: { value: number; max: number };
  advancedAt?: number;
};

function exportFrames(startSeconds: number, duration: number, fps: number) {
  return (
    Math.round((startSeconds + duration) * fps) - Math.round(startSeconds * fps)
  );
}

export function minimumCutDuration(
  profile: (typeof planningProfiles)[number],
  startSeconds: number,
  exportFps: number,
) {
  if (!(exportFps >= 1 && exportFps <= 120)) return profile.min;
  let frame = Math.round(profile.min * profile.fps);
  while (
    frame < profile.max * profile.fps &&
    exportFrames(startSeconds, frame / profile.fps, exportFps) < 1
  )
    frame++;
  return frame / profile.fps;
}

export function availableFrames(media: Media, fps: number) {
  const seconds =
    media.frames && media.fps ? media.frames / media.fps : media.duration;
  return Math.floor(seconds * fps + 1e-8);
}

export function fitsSource(
  media: Media,
  fps: number,
  span: { offset: number; sourceEnd: number },
) {
  // Keep existing cuts' one-frame rounding allowance. Sliding into extra
  // footage requires a full interval, with no cloned frames at the end.
  return (
    span.sourceEnd <=
    (span.offset ? availableFrames(media, fps) : media.duration * fps + 1)
  );
}

// Prefer decoded picture length over container duration, which can include
// audio padding. Index by take so a reorder cannot move the in/out points.
export function measuredH3Durations(takes: Take[]) {
  const durations: Record<string, number> = {};
  for (const { id, profile, media } of takes)
    if (profile === h3Profile.id && media?.frames && media.fps)
      durations[id] = media.frames / media.fps;
  return durations;
}

export function shotSeconds(
  board: Storyboard,
  shot: Storyboard["shots"][number],
) {
  if (!board.fullTakes) return shot.duration;
  return shotProfile(board, shot) === h3Profile.id
    ? h3TakeFrames(shot.duration) / h3Profile.settings.fps
    : 5;
}

export function cutTimeline(
  cut: Pick<
    Cut,
    "board" | "trims" | "settings" | "sourceOffsets" | "h3Durations"
  > & { takeIds?: string[] },
) {
  const fps = cut.settings.fps;
  let plannedTime = 0,
    endFrame = 0;
  return cut.board.shots.map((shot, i) => {
    const startSeconds = plannedTime;
    const takeId = cut.takeIds?.[i];
    const measured =
      takeId && cut.board.fullTakes ? cut.h3Durations?.[takeId] : undefined;
    const seconds = measured ?? shotSeconds(cut.board, shot);
    const frames = exportFrames(startSeconds, seconds, fps);
    plannedTime += seconds;
    const { head, tail } =
      cut.trims && Object.hasOwn(cut.trims, shot.id)
        ? cut.trims[shot.id]
        : { head: 0, tail: 0 };
    const startFrame = endFrame;
    endFrame += frames - head - tail;
    const offset =
      cut.sourceOffsets && Object.hasOwn(cut.sourceOffsets, shot.id)
        ? cut.sourceOffsets[shot.id]
        : 0;
    const sourceStart = offset + head;
    const sourceEnd = offset + frames - tail;
    return {
      startFrame,
      endFrame,
      head,
      tail,
      frames,
      startSeconds,
      offset,
      sourceStart,
      sourceEnd,
    };
  });
}
