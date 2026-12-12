import type { Storyboard } from "./storyboard.ts";
import type { Continuation, Media, Take } from "./types.ts";
export interface ExportSettings {
  width: number;
  height: number;
  fps: number;
}
export const exportSettingsMessage =
  "Use even export dimensions from 2–4096 pixels and a frame rate from 1–120 fps.";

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
  startedAt?: number;
  finishedAt?: number;
  status: "rendering" | "assembling" | "review" | "ready" | "failed";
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
  boardEdit?: { revision: number; affected: ContinuationImpact[] };
  affected?: ContinuationImpact[];
  latest?: Cut;
  progress?: Pick<Take, "status" | "error" | "lastBackendUpdate">[];
  current?: Cut;
  candidates?: Record<string, { id: string; seed: number }[]>;
}

export function cutTimeline(cut: Pick<Cut, "board" | "trims" | "settings">) {
  const fps = cut.settings.fps;
  let plannedTime = 0,
    endFrame = 0;
  return cut.board.shots.map((shot) => {
    const plannedStart = Math.round(plannedTime * fps);
    plannedTime += shot.duration;
    const frames = Math.round(plannedTime * fps) - plannedStart;
    const { head, tail } =
      cut.trims && Object.hasOwn(cut.trims, shot.id)
        ? cut.trims[shot.id]
        : { head: 0, tail: 0 };
    const startFrame = endFrame;
    endFrame += frames - head - tail;
    return { startFrame, endFrame, head, tail, frames };
  });
}
