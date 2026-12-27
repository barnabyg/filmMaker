// Development-only remeasurement. A dark band splits the warm component
// in a real insert. Require three aligned metal regions separated by exactly
// two narrow dark bands. Never bridge a hand or infer an obscured tip.
import { measureMotion, type Raster } from "./relative-motion.ts";

function median(values: number[]) {
  return values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
}
export function broadside({ width, height, rgb }: Raster) {
  const columns = Array.from({ length: width }, (): number[] => []);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = 3 * (y * width + x),
        r = rgb[i],
        g = rgb[i + 1],
        b = rgb[i + 2];
      if (r - b > 25 && g - b > 20 && r - g < g - b) columns[x].push(y);
    }
  const ranges: { start: number; end: number }[] = [];
  const scale = width / 512;
  for (const [x, ys] of columns.entries()) {
    if (ys.length < 10 * scale) continue;
    const last = ranges.at(-1);
    if (!last || x - last.end > 4 * scale) ranges.push({ start: x, end: x });
    else last.end = x;
  }
  const parts = ranges
    .filter((r) => r.end - r.start >= 12 * scale)
    .map(({ start, end }) => {
      const samples = columns.slice(start, end + 1).filter((c) => c.length);
      return {
        start,
        end,
        diameter: median(samples.map((c) => c.length)),
        y: median(samples.map((c) => c[Math.floor(c.length / 2)])),
      };
    });
  if (parts.length !== 3) return null;
  const [a, b, c] = parts;
  const diameter = (a.diameter + c.diameter) / 2,
    y = Math.round(median(parts.map((p) => p.y)));
  if (
    a.start < 2 ||
    c.end >= width - 2 ||
    y < diameter ||
    y + diameter >= height ||
    parts.some(
      (p) =>
        Math.abs(p.y - y) > diameter * 0.23 ||
        p.diameter < 0.55 * diameter ||
        p.diameter > 1.3 * diameter,
    )
  )
    return null;
  const left = (a.end + b.start) / 2,
    right = (b.end + c.start) / 2;
  for (const [begin, end] of [
    [a.end, b.start],
    [b.end, c.start],
  ]) {
    if (end - begin < 0.08 * diameter || end - begin > 0.55 * diameter)
      return null;
    const x = Math.floor((begin + end) / 2);
    const levels = [];
    for (let j = y - Math.floor(diameter / 4); j <= y + diameter / 4; j++) {
      const offset = (j * width + x) * 3;
      levels.push(Math.max(rgb[offset], rgb[offset + 1], rgb[offset + 2]));
    }
    if (median(levels) > 115) return null;
  }
  // Check the span separately using horizontal rows, including reflections.
  const spans = [];
  for (let j = y - Math.floor(diameter * 0.18); j <= y + diameter * 0.18; j++) {
    const points = [];
    for (let i = 0; i < width; i++) {
      const n = (j * width + i) * 3;
      if (rgb[n + 1] - rgb[n + 2] > 35 && rgb[n] - rgb[n + 1] < 35)
        points.push(i);
    }
    if (points.length >= diameter * 2)
      spans.push(points[points.length - 1] - points[0]);
  }
  if (!spans.length) return null;
  const span = median(spans);
  if (Math.abs(span - (c.end - a.start)) > 0.7 * diameter) return null;
  return {
    mark: {
      x: (a.start + c.end) / 2,
      y,
      angle: Math.atan2(c.y - a.y, c.end - a.start),
      diameter,
      left,
      right,
      margins: [(left - a.start) / diameter, (c.end - right) / diameter].sort(
        (x, y) => x - y,
      ),
      spacing: (right - left) / diameter,
    },
    span: span / diameter,
  };
}

export function diagnose(images: Raster[], frames: number[]) {
  const readings = images.map(broadside);
  const candidates = [];
  for (const step of [1, 2, 3]) {
    for (let i = 0; i + 2 * step < frames.length; i++) {
      const indices = [i, i + step, i + 2 * step];
      const triple = indices.map((n) => readings[n]);
      const motion = measureMotion(triple.map((t) => t?.mark ?? null));
      const [a, b, c] = triple;
      if (!a || !b || !c || motion.verdict !== "pass") continue;
      if (
        b.span - a.span < 0.12 ||
        c.span - b.span < 0.12 ||
        c.span - a.span < 0.64
      )
        continue;
      candidates.push(indices.map((n) => frames[n]));
    }
  }
  return { readings, candidates };
}
