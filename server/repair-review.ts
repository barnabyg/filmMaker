import type { Cut } from "../shared/film.ts";
import type { AudioReport } from "../shared/audio.ts";
import type { VisualReview } from "../shared/visual-review.ts";
import type { Take } from "../shared/types.ts";
export type Assessment =
  | { status: "interval" }
  | { status: "pass" | "uncertain"; reason: string }
  | {
      status: "performance" | "omission";
      shot: number;
      reason: string;
      alternatives: { offset: number; takeId?: string }[];
    };
export const repairEvaluator: {
  /** Versioned combination of picture, sound and join checks. */
  id?: string;
  evaluate: (input: {
    cut: Cut;
    run: NonNullable<Cut["repair"]>;
    picture: VisualReview;
    audio: AudioReport;
    available: Take[];
  }) => Promise<Assessment>;
} = {
  async evaluate({ picture, audio, cut, run }) {
    if (!cut.automatic && (run.intervals || (picture.digest && !picture.issue)))
      return { status: "interval" };
    const sound = audio.findings.find((f) => f.kind === "problem");
    return {
      status: "uncertain",
      reason: [
        "Picture and sound checks are unqualified for automatic repairs. Review this cut manually.",
        picture.issue,
        sound && `Shot ${sound.shot} at ${sound.start} s · ${sound.observed}`,
      ]
        .filter(Boolean)
        .join(" "),
    };
  },
};
