import { isDeepStrictEqual } from "node:util";
import { effectiveInputs } from "../shared/production.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import type { Cut } from "../shared/film.ts";
import { checkTiming } from "./sound-plan.ts";
import { requireContinuity, StoryboardError } from "./storyboard.ts";

export function editorialSettings(cut?: Cut) {
  return {
    observedMotion: cut?.observedMotion,
    trims: cut?.trims,
    sourceOffsets: cut?.sourceOffsets,
    manualSelections: cut?.manualSelections,
    mix: cut?.mix,
  };
}

export function editorialDraft(
  current: Cut,
  board: Storyboard,
  mode: "automatic" | "manual" = "automatic",
): Cut | undefined {
  if (
    current.board.revision >= board.revision ||
    current.board.shots.length !== board.shots.length
  )
    return;
  const old = new Map(
    current.board.shots.map((shot, i) => [
      shot.id,
      { shot, id: current.takeIds[i] },
    ]),
  );
  const takeIds: string[] = [];
  for (const shot of board.shots) {
    const previous = old.get(shot.id);
    if (
      !previous ||
      !isDeepStrictEqual(
        effectiveInputs(current.board, previous.shot),
        effectiveInputs(board, shot),
      ) ||
      !isDeepStrictEqual(
        { ...previous.shot, duration: shot.duration, locked: shot.locked },
        shot,
      )
    )
      return;
    takeIds.push(previous.id);
  }
  if (
    board.shots.every(
      (s, i) =>
        s.id === current.board.shots[i].id &&
        s.duration === current.board.shots[i].duration,
    )
  )
    return;
  try {
    requireContinuity(board.shots);
    checkTiming(board, current.settings.fps, { ...current, takeIds });
  } catch (error) {
    if (mode === "automatic" && error instanceof StoryboardError) return;
    throw error;
  }
  return { ...current, board, takeIds };
}
