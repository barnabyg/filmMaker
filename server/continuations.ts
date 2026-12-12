import {
  cutTimeline,
  type Cut,
  type ContinuationImpact,
} from "../shared/film.ts";
import { sourceFrame } from "./source-frame.ts";
import { findTake } from "./takes.ts";

export function continuationImpacts(
  current: Cut,
  draft: Cut,
  marked: Set<string>,
) {
  const before = cutTimeline(current);
  const after = cutTimeline(draft);
  const affected = new Map<number, ContinuationImpact>();
  const children = new Map<number, ContinuationImpact[]>();
  const indices = new Map(draft.board.shots.map((s, i) => [s.id, i]));
  for (const [i, shot] of draft.board.shots.entries()) {
    const consumed = findTake(draft.takeIds[i])?.continuation;
    if (!consumed) continue;
    const src = indices.get(consumed.shotId);
    const oldSrc = current.board.shots.findIndex(
      (s) => s.id === consumed.shotId,
    );
    if (src === undefined || oldSrc < 0) continue;
    // Older takes stored the concrete frame alone. Use their cut's matching
    // storyboard transition to recover the original take and frame selectors.
    const legacy =
      shot.continuation?.shotId === consumed.shotId
        ? shot.continuation
        : undefined;
    const pinnedTake =
      consumed.binding?.pinnedTake ?? (legacy ? !!legacy.takeId : true);
    const followsEnd = consumed.binding
      ? !!consumed.binding.cutEnd
      : legacy?.frame === "cut-end";
    const sourceId = pinnedTake ? consumed.takeId : draft.takeIds[src];
    const source = findTake(sourceId);
    if (!source) continue;
    const replacing = !pinnedTake && marked.has(consumed.shotId);
    const switched =
      !pinnedTake && draft.takeIds[src] !== current.takeIds[oldSrc];
    const end = (span: (typeof before)[number]) => ({
      frame: span.frames - span.tail - 1,
      fps: draft.settings.fps,
    });
    const cutEnd = followsEnd ? end(after[src]) : undefined;
    const frame = cutEnd ? sourceFrame(source, cutEnd) : consumed.frame;
    const trimmed =
      followsEnd && sourceFrame(source, end(before[oldSrc])) !== frame;
    const impact: ContinuationImpact = {
      shot: i + 1,
      title: shot.action || shot.prompt,
      source: src + 1,
      consumed,
      downstream: false,
      proposed: {
        shotId: consumed.shotId,
        takeId: sourceId,
        frame,
        binding: { pinnedTake, cutEnd },
      },
    };
    if (!pinnedTake) {
      const edges = children.get(src + 1) ?? [];
      edges.push(impact);
      children.set(src + 1, edges);
    }
    if (
      replacing ||
      ((switched || trimmed) &&
        (consumed.takeId !== sourceId || consumed.frame !== frame))
    )
      affected.set(i + 1, impact);
  }
  // Follow take dependencies even if the editor has reordered playback.
  for (const impact of affected.values()) {
    for (const child of children.get(impact.shot) ?? []) {
      if (!affected.has(child.shot))
        affected.set(child.shot, { ...child, downstream: true });
    }
  }
  return [...affected.values()];
}
