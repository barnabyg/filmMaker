import type { Raster } from "./relative-motion.ts";

// Instrumented input, independent of the pixel measurements. Generate three
// stills, never a movie. The evaluator receives no positions or motion labels.
const cases = [
  "extension",
  "extension with camera motion",
  "drawing",
  "lifting",
  "rotation",
  "zoom",
  "unchanged",
  "closing",
] as const;
type Kind = (typeof cases)[number];
export const groups = ["development", "holdout"] as const;
export type Group = (typeof groups)[number];

export function protocol(group: Group, paired = false) {
  const independent = group === "holdout";
  return cases.map((kind, index) => ({
    kind,
    expected: kind.startsWith("extension")
      ? ("pass" as const)
      : ("fail" as const),
    frames: paired
      ? independent
        ? [1, 9, 22]
        : [3, 11, 20]
      : independent
        ? [2, 13, 23]
        : [0, 8, 16],
    views: [0, 0.5, 1].map((t) => {
      const base = view(kind, index, t, independent);
      if (!paired) return base;
      // Fresh views for the second experiment. Vary proportions, rotation,
      // position, illumination and the timing of the middle sample.
      const factor = independent ? 1.13 : 0.93;
      const pose = view(
        kind,
        index,
        t === 0.5 ? (independent ? 0.41 : 0.57) : t,
        independent,
      );
      return {
        ...pose,
        x: pose.x + (independent ? -23 : 37),
        y: pose.y + (independent ? 7 : -9),
        radius: pose.radius * factor,
        gap: pose.gap * factor * (independent ? 1.06 : 1.09),
        angle: -pose.angle + (independent ? -0.18 : 0.12),
        paired: true,
      };
    }),
  }));
}

function view(kind: Kind, index: number, t: number, alternate: boolean) {
  const combined = kind === "extension with camera motion";
  const scale =
    (alternate ? 0.87 : 1) * (kind === "zoom" || combined ? 0.86 + 0.4 * t : 1);
  const radius = (alternate ? 17 : 15) * scale;
  const lengthening = kind.startsWith("extension")
    ? t
    : kind === "closing"
      ? 1 - t
      : 0;
  const gap =
    scale * ((alternate ? 72 : 62) + (alternate ? 45 : 61) * lengthening);
  const x = 256 + (kind === "drawing" || combined ? (t - 0.5) * 116 : 0);
  const y = 144 + (kind === "lifting" || combined ? (0.5 - t) * 104 : 0);
  const angle =
    (alternate ? -0.38 + index * 0.026 : 0.06) +
    (kind === "rotation" || combined
      ? (t - 0.5) * (alternate ? -0.79 : 0.62)
      : 0);
  return { radius, gap, x, y, angle, alternate };
}
type View = ReturnType<typeof view> & { paired?: boolean };
export function instrument({
  radius: r,
  gap,
  x,
  y,
  angle,
  alternate,
  paired,
}: View): Raster {
  const width = 512,
    height = 288;
  const rgb = Buffer.alloc(width * height * 3);
  const c = Math.cos(angle),
    s = Math.sin(angle);
  for (let j = 0; j < height; j++)
    for (let i = 0; i < width; i++) {
      const u = (i - x) * c + (j - y) * s,
        v = (j - y) * c - (i - x) * s;
      const d = (Math.abs(u) - gap / 2) / r;
      const ring = Math.abs(d) < (alternate ? 0.19 : 0.14);
      const size = ring ? 1.12 : d < 0 ? 0.88 : 1;
      const pos = (j * width + i) * 3;
      const grain =
        (alternate ? 4 * Math.sin(i * 2.4 + j * 5.7) : 0) +
        (paired ? 2 * Math.cos(i * 0.6 + j * 0.8) : 0);
      if (d > 2.35 || Math.abs(v) > size * r) {
        const base = paired
          ? (alternate ? 33 : 77) + 25 * Math.sin(i / 83) * Math.cos(j / 64)
          : alternate
            ? 62 + j / 6
            : 32 + j / 12;
        rgb[pos] = base + grain;
        rgb[pos + 1] = base + 11 + grain;
        rgb[pos + 2] = base + 23 + grain;
        continue;
      }
      const normal = ((paired ? -1 : 1) * v) / (size * r);
      const specular = Math.exp(-(((normal + 0.38) * 7) ** 2));
      const light = 0.76 - 0.31 * normal + 0.26 * specular;
      const value = (ring ? 87 : d < 0 ? 209 : 229) * light + grain;
      rgb[pos] = Math.min(255, value);
      rgb[pos + 1] = Math.min(255, value * (alternate ? 0.77 : 0.83));
      rgb[pos + 2] = value * 0.32;
    }
  return { width, height, rgb };
}
