import type { ExportSettings } from "./film.ts";
import { effectiveInputs } from "./production.ts";
import type { Storyboard } from "./storyboard.ts";

export interface AutomaticPair {
  id: string;
  profile: string;
  draft: ExportSettings;
  final: ExportSettings;
}
export interface Availability {
  qualified: AutomaticPair[];
  reason?: string;
}

export const unqualified =
  "Automatic unavailable. This workflow needs a feasibility and cost study, a human-reviewed prompt-only success and calibrated picture and sound checks with no missed critical errors. Choose Draft for approval.";

function matches(a: ExportSettings, b: ExportSettings) {
  return a.width === b.width && a.height === b.height && a.fps === b.fps;
}

export function automaticOption(
  availability: Availability | undefined,
  board: Storyboard,
  draft: ExportSettings | undefined,
  final: ExportSettings,
): { id?: string; reason?: string } {
  if (!availability) return { reason: "Checking Automatic availability…" };
  if (availability.reason) return { reason: availability.reason };
  const profiles = board.shots.length
    ? board.shots.map((s) => effectiveInputs(board, s).profile)
    : [
        board.defaults?.profile,
        ...Object.values(board.scenes ?? {}).flatMap((s) =>
          s.profile ? [s.profile] : [],
        ),
      ];
  const pair = availability.qualified.find(
    (q) =>
      profiles.every((profile) => profile === q.profile) &&
      draft &&
      matches(q.draft, draft) &&
      matches(q.final, final),
  );
  if (pair) return { id: pair.id };
  const supported = availability.qualified.map(
    ({ profile, draft, final }) =>
      `${profile} · ${draft.width} × ${draft.height} to ${final.width} × ${final.height} at ${final.fps} fps`,
  );
  return {
    reason: `Automatic unavailable for this selection. Choose a qualified workflow and format (${supported.join(", ")}) or Draft for approval.`,
  };
}
