import type { ExportFrame, Take } from "./types.ts";

// FFmpeg's fps filter rounds each source timestamp to the nearest export frame.
// When several source frames land together, it shows the last one.
export function sourceFrame(take: Take | { fps: number }, end: ExportFrame) {
  const fps = "fps" in take ? take.fps : (take.media?.fps ?? take.settings.fps);
  const frames =
    "fps" in take ? Infinity : (take.media?.frames ?? take.settings.frames);
  return Math.min(
    frames - 1,
    Math.ceil(((end.frame + 0.5) * fps) / end.fps) - 1,
  );
}
