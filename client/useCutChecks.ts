import { useState } from "react";
import type { AudioReport } from "../shared/audio.ts";
import type { VisualReview } from "../shared/visual-review.ts";
import type { Cut } from "../shared/film.ts";
import { api } from "./api.ts";

type Check<T> = { cutId: number; pending: boolean; report?: T; error?: string };

function useCheck<T extends AudioReport | VisualReview>(
  cut: Cut | undefined,
  request: (cut: Cut) => Promise<T>,
) {
  const [state, setState] = useState<Check<T>>();
  const current = state?.cutId === cut?.id ? state : undefined;
  async function run() {
    if (!cut || current?.pending) return;
    const job = { cutId: cut.id, pending: true };
    setState(job);
    try {
      const report = await request(cut);
      if (report.cutId !== cut.id)
        throw Error("The cut changed. Score the latest cut.");
      setState((s) =>
        s === job ? { cutId: cut.id, pending: false, report } : s,
      );
    } catch (error) {
      setState((s) =>
        s === job ? { cutId: cut.id, pending: false, error: String(error) } : s,
      );
    }
  }
  return { ...current, run };
}

export function useCutChecks(cut?: Cut) {
  const picture = useCheck<VisualReview>(cut, (c) =>
    api(`/api/projects/${c.projectId}/visual-review`, { cutId: c.id }),
  );
  const audio = useCheck<AudioReport>(cut, (c) =>
    api(`/api/projects/${c.projectId}/films`, {
      action: "audio-review",
      cutId: c.id,
    }),
  );
  return { picture, audio };
}

export type CutChecks = ReturnType<typeof useCutChecks>;
