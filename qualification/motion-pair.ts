import type { Evidence } from "./temporal.ts";
import { measureMotion, type Mark, type Raster } from "./relative-motion.ts";
import { event } from "./event-review.ts";

export const pairedVersion = "relative-motion@2";
export const silhouetteLimits = { minGrowth: 0.64, step: 0.12, stable: 0.3 };

// Independent pixel cue: measure the minimum-area rectangle of the entire
// bright brass silhouette, without using the ring detector's mask or axis.
// Multiple similar objects, cut-off ends and clutter must not count.
export function aspect({ width, height, rgb }: Raster) {
  const points: { x: number; y: number }[] = [];
  let count = 0;
  for (let y = 0; y < height; y++) {
    let left = width,
      right = -1;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      if (rgb[i] - rgb[i + 2] < 59 || rgb[i + 1] - rgb[i + 2] < 34) continue;
      if (!x || !y || x === width - 1 || y === height - 1) return null;
      count++;
      left = Math.min(left, x);
      right = x;
    }
    if (right >= left) points.push({ x: left, y }, { x: right, y });
  }
  if (count < 400) return null;
  let area = Infinity,
    ratio = 0;
  for (let step = 0; step < 360; step++) {
    const t = (step * Math.PI) / 720,
      c = Math.cos(t),
      s = Math.sin(t);
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const { x, y } of points) {
      const u = x * c + y * s,
        v = y * c - x * s;
      minX = Math.min(minX, u);
      maxX = Math.max(maxX, u);
      minY = Math.min(minY, v);
      maxY = Math.max(maxY, v);
    }
    const a = maxX - minX + 1,
      b = maxY - minY + 1;
    if (a * b < area) {
      area = a * b;
      ratio = Math.max(a, b) / Math.min(a, b);
    }
  }
  return count / area >= 0.6 && ratio >= 3 ? ratio : null;
}
export function corroborate(
  samples: Evidence[],
  marks: Mark[],
  aspects: (number | null)[],
): ReturnType<typeof event> & { silhouetteConflict?: true } {
  const movement = measureMotion(marks);
  const last = samples.at(-1);
  const [a, b, c] = aspects;
  if (
    movement.verdict === "inconclusive" ||
    aspects.length !== 3 ||
    a === null ||
    b === null ||
    c === null
  )
    return event(
      "inconclusive",
      last,
      "Missing landmarks or ambiguous silhouette.",
    );
  if (
    samples.length !== 3 ||
    samples.some(
      (e) =>
        e.question !== "instrument" ||
        e.value !== true ||
        e.flag ||
        !/\b(?:tube|cylinder|cylindrical|barrel|telescope|rod)\b/i.test(
          e.observation ?? "",
        ) ||
        !/\b(?:two|2|pair)\b/i.test(e.observation ?? "") ||
        !/\b(?:bands?|rings?|stripes?)\b/i.test(e.observation ?? "") ||
        /\b(?:hidden|covered|clipped|cropped|occluded|not visible|obscured|unclear)\b/i.test(
          e.observation ?? "",
        ),
    )
  )
    return event(
      "inconclusive",
      last,
      "Need one whole instrument with both bands in each view.",
    );
  const { stable, minGrowth, step } = silhouetteLimits;
  const agrees = movement.rigid
    ? Math.max(a, b, c) - Math.min(a, b, c) <= stable
    : movement.verdict === "pass"
      ? c - a >= minGrowth && Math.min(c - b, b - a) >= step
      : a - c >= minGrowth && Math.min(a - b, b - c) >= step;
  return agrees
    ? event(movement.verdict, last, "Joint spacing and silhouette agree.")
    : {
        ...event(
          "inconclusive",
          last,
          "Silhouette does not corroborate joint movement.",
        ),
        silhouetteConflict: true,
      };
}
