import type { AudioFinding } from "../shared/audio.ts";

// Five-millisecond peaks of the first difference on either stereo channel.
// A regular rhythm supports a timing observation, never a sound identity.
export function ticking(
  pcm: Int16Array,
  rate: number,
  start: number,
  end: number,
): NonNullable<AudioFinding["rhythm"]> {
  const peaks: number[] = [];
  const from = 2 * Math.round(start * rate),
    stop = 2 * Math.round(end * rate),
    block = (2 * rate) / 200;
  for (let i = from; i < stop; i += block) {
    let peak = 0;
    for (let j = Math.max(from + 2, i); j < Math.min(stop, i + block); j++)
      peak = Math.max(peak, Math.abs(pcm[j] - pcm[j - 2]));
    peaks.push(peak);
  }
  const median =
    peaks.toSorted((a, b) => a - b)[Math.floor(peaks.length / 2)] ?? 0;
  const threshold = Math.max(20, 5 * median);
  const seconds: number[] = [];
  for (let i = 0; i < peaks.length; i++) {
    if (peaks[i] < threshold) continue;
    let k = i;
    while (k + 1 < peaks.length && peaks[k + 1] >= threshold) k++;
    // Reject sustained noise and merge short echoes of one impulse.
    const time = Number((start + i / 200).toFixed(3));
    if (k - i < 8 && time - (seconds.at(-1) ?? -1) >= 0.08) seconds.push(time);
    i = k;
  }
  if (end - start < 1) return { seconds, verdict: "inconclusive" };
  if (seconds.length < 4) return { seconds, verdict: "fail" };
  const intervals = seconds.slice(1).map((t, i) => t - seconds[i]);
  const period = intervals.toSorted((a, b) => a - b)[
    Math.floor(intervals.length / 2)
  ];
  const regular =
    period >= 0.1 &&
    period <= 1.25 &&
    intervals.every(
      (gap) => Math.abs(gap - period) <= Math.max(0.015, period * 0.08),
    );
  return {
    seconds,
    verdict: regular ? "pass" : "fail",
    period: regular ? Number(period.toFixed(3)) : undefined,
  };
}
