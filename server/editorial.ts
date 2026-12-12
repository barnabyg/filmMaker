import { isDeepStrictEqual } from "node:util";
import { effectiveInputs } from "../shared/production.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import type { Cut } from "../shared/film.ts";

export function editorialDraft(
  current: Cut,
  board: Storyboard,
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
  return { ...current, board, takeIds };
}
