import { useLayoutEffect, useRef } from "react";
import type { cutTimeline } from "../shared/film.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import { shotTitle } from "./shotTitle.ts";

export function ShotTimeline({
  board,
  spans,
  fps,
  selected,
  select,
}: {
  board: Storyboard;
  spans: ReturnType<typeof cutTimeline>;
  fps: number;
  selected?: number;
  select: (index: number, seconds: number) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (selected === undefined) return;
    const track = strip.current;
    const card = track?.children[selected];
    if (!track || !card) return;
    const reveal = () => {
      const bounds = track.getBoundingClientRect();
      const item = card.getBoundingClientRect();
      if (item.left < bounds.left)
        track.scrollLeft += item.left - bounds.left - 4;
      else if (item.right > bounds.right)
        track.scrollLeft += item.right - bounds.right + 4;
    };
    const observer = new ResizeObserver(reveal);
    observer.observe(track);
    reveal();
    return () => observer.disconnect();
  }, [selected]);
  return (
    <div className="shot-timeline">
      <strong>
        Timeline · {Number(((spans.at(-1)?.endFrame ?? 0) / fps).toFixed(3))} s
        · {fps} fps
      </strong>
      <div ref={strip}>
        {spans.map(({ startFrame, endFrame }, i) => {
          const shot = board.shots[i];
          const label = `${i + 1}. ${shotTitle(shot)}`;
          return (
            <button
              key={shot.id}
              type="button"
              title={label}
              aria-label={`Go to ${label}`}
              aria-current={i === selected ? "true" : undefined}
              style={{ flexGrow: Math.max(1, endFrame - startFrame) }}
              onClick={() => select(i, startFrame / fps)}
            >
              <span>{label}</span>
              <small>{Number((startFrame / fps).toFixed(3))} s</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
