import type { Verdict } from "../shared/review-score.ts";
export interface Raster {
  width: number;
  height: number;
  rgb: Buffer;
}
export const motionVersion = "relative-motion@1";
export const limits = {
  minWidth: 12,
  minAspect: 3,
  minFill: 0.61,
  minContrast: 0.34,
  maxRotation: 0.62,
  maxScale: 1.45,
  maxRelativeDrift: 0.29,
  minStep: 0.23,
  minGrowth: 1,
  stable: 0.18,
};

// Find connected warm-metal surfaces. Reject truncated regions, and never
// combine disjoint bright patches across a hand into one longer instrument.
function components({ width: w, height: h, rgb }: Raster) {
  const mask = new Uint8Array(w * h);
  for (let n = 0; n < mask.length; n++) {
    const r = rgb[n * 3],
      g = rgb[n * 3 + 1],
      b = rgb[n * 3 + 2];
    if (r > 38 && g >= 0.66 * r && g <= 1.08 * r && b < 0.76 * g && g - b > 10)
      mask[n] = 1;
  }
  const parts: number[][] = [];
  for (let n = 0; n < mask.length; n++) {
    if (!mask[n]) continue;
    mask[n] = 0;
    const queue = [n];
    let cropped = false;
    for (const i of queue) {
      if (i < w || i >= mask.length - w || i % w === 0 || i % w === w - 1) {
        cropped = true;
        continue;
      }
      for (const j of [i - 1, i + 1, i - w, i + w])
        if (mask[j]) {
          mask[j] = 0;
          queue.push(j);
        }
    }
    if (!cropped && queue.length >= 400) parts.push(queue);
  }
  return parts;
}
function quantile(a: number[], p: number) {
  return a[Math.floor((a.length - 1) * p)];
}
function measure({ width: w, rgb }: Raster, part: number[]) {
  let x = 0,
    y = 0;
  for (const n of part) {
    x += n % w;
    y += Math.floor(n / w);
  }
  x /= part.length;
  y /= part.length;
  let xx = 0,
    xy = 0,
    yy = 0;
  for (const n of part) {
    const a = (n % w) - x,
      b = Math.floor(n / w) - y;
    xx += a * a;
    xy += a * b;
    yy += b * b;
  }
  // Principal axis removes translation and in-plane rotation. Measure
  // the separation of two transverse bands in local barrel diameters.
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  const c = Math.cos(angle),
    s = Math.sin(angle);
  const bins = new Map<number, { v: number; light: number }[]>();
  for (const n of part) {
    const a = (n % w) - x,
      b = Math.floor(n / w) - y,
      u = Math.round(a * c + b * s);
    const col = bins.get(u) ?? [];
    col.push({ v: b * c - a * s, light: rgb[n * 3 + 1] });
    bins.set(u, col);
  }
  const axis = [...bins.keys()].sort((a, b) => a - b);
  const widths = axis
    .map((u) => bins.get(u)?.length ?? 0)
    .sort((a, b) => a - b);
  const diameter = quantile(widths, 0.65);
  if (
    diameter < limits.minWidth ||
    axis.length < limits.minAspect * diameter ||
    part.length < limits.minFill * diameter * axis.length
  )
    return;
  // Require support on both sides of the axis, rejecting partial rings.
  const profile = axis.map((u) => {
    const col = bins.get(u) ?? [];
    return [-1, 1].map((side) => {
      const pixels = col.filter(
        (p) => p.v * side >= 0 && p.v * side < diameter * 0.3,
      );
      return pixels.length < diameter * 0.14
        ? NaN
        : pixels.reduce((v, p) => v + p.light, 0) / pixels.length;
    });
  });
  const baseline = [0, 1].map((i) =>
    quantile(
      profile
        .map((p) => p[i])
        .filter(Number.isFinite)
        .sort((a, b) => a - b),
      0.65,
    ),
  );
  const rings: number[][] = [];
  let last = -Infinity;
  for (const [i, u] of axis.entries()) {
    if (!profile[i].every((v, k) => v < baseline[k] * (1 - limits.minContrast)))
      continue;
    if (u > last + 1) rings.push([]);
    rings[rings.length - 1].push(u);
    last = u;
  }
  const bands = rings.filter((r) => r.length >= Math.max(2, diameter * 0.055));
  if (bands.length !== 2 || bands.some((r) => r.length > diameter * 0.45))
    return;
  const [left, right] = bands.map((r) => (r[0] + r[r.length - 1]) / 2);
  const margins = [left - axis[0], axis[axis.length - 1] - right]
    .map((d) => d / diameter)
    .sort((a, b) => a - b);
  const inside = axis.filter((u) => u >= left && u <= right);
  if (
    margins[0] < 0.4 ||
    right - left < diameter ||
    inside.length < right - left ||
    inside.some((u) => (bins.get(u)?.length ?? 0) < diameter * 0.55)
  )
    return;
  return {
    x,
    y,
    angle,
    diameter,
    left,
    right,
    margins,
    spacing: (right - left) / diameter,
  };
}

export function landmarks(frame: Raster) {
  const matches = components(frame).flatMap(
    (part) => measure(frame, part) ?? [],
  );
  return matches.length === 1 ? matches[0] : null;
}
export type Mark = ReturnType<typeof landmarks>;

export function measureMotion(marks: Mark[]): {
  verdict: Verdict;
  reason: string;
  rigid?: boolean;
} {
  const visible = marks.filter((m) => m !== null);
  if (marks.length !== 3 || visible.length !== 3)
    return {
      verdict: "inconclusive",
      reason: "Need two unambiguous joints throughout.",
    };
  for (const [i, b] of visible.entries()) {
    if (!i) continue;
    const a = visible[i - 1];
    if (
      Math.abs(Math.cos(b.angle - a.angle)) < Math.cos(limits.maxRotation) ||
      Math.max(a.diameter, b.diameter) >
        Math.min(a.diameter, b.diameter) * limits.maxScale ||
      Math.hypot(a.x - b.x, a.y - b.y) > 5 * Math.max(a.diameter, b.diameter) ||
      a.margins.some(
        (v, k) => Math.abs(v - b.margins[k]) > limits.maxRelativeDrift,
      )
    )
      return {
        verdict: "inconclusive",
        reason: "Orientation, scale or landmark track is unstable.",
      };
  }
  const [a, b, c] = visible.map((m) => m.spacing);
  if (c - a >= limits.minGrowth && Math.min(b - a, c - b) >= limits.minStep)
    return {
      verdict: "pass",
      reason: "Both intervals show increasing relative separation.",
    };
  if (Math.max(a, b, c) - Math.min(a, b, c) <= limits.stable)
    return { verdict: "fail", rigid: true, reason: "Stable joint spacing." };
  if (a - c >= limits.minGrowth && Math.min(a - b, b - c) >= limits.minStep)
    return { verdict: "fail", rigid: false, reason: "Contraction." };
  return {
    verdict: "inconclusive",
    reason: "Small or inconsistent relative change.",
  };
}
