import { assessAudio } from "../server/audio-evaluation.ts";
import type { Cut } from "../shared/film.ts";
import { reviewScore } from "../shared/review-score.ts";

// Separate audibility from identification. Incidental atmosphere alone cannot
// veto a cut. Silence, bad joins, required effects and dialogue still matter.
export async function soundEvents(
  cut: Cut,
  file: string,
  requiredEffect: boolean,
) {
  const raw = await assessAudio(cut, file);
  const incidental = raw.findings.filter(
    (f) => f.check === "cue" && !requiredEffect && f.kind === "uncertain",
  );
  const critical = raw.findings.filter((f) => !incidental.includes(f));
  const audible = raw.findings.some(
    (f) => f.check === "cue" && f.kind === "uncertain",
  );
  const verdict = critical.length
    ? reviewScore("events@3", critical).score.verdict
    : audible
      ? "pass"
      : "inconclusive";
  return { critical: verdict, incidental, raw };
}
