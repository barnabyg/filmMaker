// Allow for media clocks rounding a seek just below a frame boundary.
export function playbackFrame(seconds: number, fps: number) {
  return Math.floor(seconds * fps + 0.0001);
}
