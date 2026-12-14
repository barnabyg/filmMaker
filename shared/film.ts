import type { planningProfiles, Storyboard } from "./storyboard.ts";
import type { Continuation, Media, Take } from "./types.ts";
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
export interface Cut {
  id: number;
  projectId: string;
  board: Storyboard;
  takeIds: string[];
  settings: ExportSettings;
  trims?: Record<string, { head: number; tail: number }>;
  compareFirst?: boolean;
  pauseRequested?: boolean;
  cancelRequested?: boolean;
  cancelledAtRevision?: number;
  failedJobId?: number;
  startedAt?: number;
  finishedAt?: number;
  status:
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
export interface FilmState {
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
  candidates?: Record<string, { id: string; seed: number }[]>;
}

export type ShotProgress = Pick<
  Take,
  | "status"
  | "error"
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

export function cutTimeline(cut: Pick<Cut, "board" | "trims" | "settings">) {
  const fps = cut.settings.fps;
  let plannedTime = 0,
    endFrame = 0;
  return cut.board.shots.map((shot) => {
    const startSeconds = plannedTime;
    const frames = exportFrames(startSeconds, shot.duration, fps);
    plannedTime += shot.duration;
    const { head, tail } =
      cut.trims && Object.hasOwn(cut.trims, shot.id)
        ? cut.trims[shot.id]
        : { head: 0, tail: 0 };
    const startFrame = endFrame;
    endFrame += frames - head - tail;
    return { startFrame, endFrame, head, tail, frames, startSeconds };
  });
}
