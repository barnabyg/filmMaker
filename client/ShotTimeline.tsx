import {
  type ReactNode,
  type RefObject,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { cutTimeline } from "../shared/film.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import { shotTitle } from "./shotTitle.ts";
import { playbackFrame } from "./playbackFrame.ts";
import "./timeline.css";

export function ShotTimeline({
  board,
  spans,
  fps,
  selected,
  select,
  thumbnail,
  children,
  player,
  previewTakeId,
  sourceTime = 0,
  marked,
}: {
  board: Storyboard;
  spans: ReturnType<typeof cutTimeline>;
  fps: number;
  player: RefObject<HTMLVideoElement | null>;
  previewTakeId?: string;
  sourceTime?: number;
  marked?: string[];
  selected?: number;
  select?: (index: number, seconds: number) => void;
  thumbnail: (index: number) => ReactNode;
  children?: ReactNode;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [cursor, setCursor] = useState({ id: "", offset: 0 });
  const total = Math.max(1, spans.at(-1)?.endFrame ?? 0);
  const [cutFrame, setCutFrame] = useState(0);
  const selectedIndex =
    selected ??
    Math.max(
      0,
      spans.findIndex((span) => cutFrame < span.endFrame),
    );
  const id = board.shots[selectedIndex].id;
  const span = spans[selectedIndex];
  const frame =
    selected === undefined
      ? cutFrame
      : Math.max(
          span.startFrame,
          Math.min(
            span.endFrame - 1,
            span.startFrame + (cursor.id === id ? cursor.offset : 0),
          ),
        );
  const origin = selected === undefined ? "" : id;
  useLayoutEffect(() => {
    if (origin && !previewTakeId) return;
    const video = player.current;
    if (!video) return;
    function update() {
      if (!video) return;
      const offset = Math.max(
        0,
        playbackFrame(video.currentTime - sourceTime, fps),
      );
      if (origin) setCursor({ id: origin, offset });
      else setCutFrame(Math.min(total - 1, offset));
    }
    if (!origin) update();
    video.addEventListener("timeupdate", update);
    video.addEventListener("seeked", update);
    return () => {
      video.removeEventListener("timeupdate", update);
      video.removeEventListener("seeked", update);
    };
  }, [player, previewTakeId, origin, fps, sourceTime, total]);
  const fraction = frame / total;
  const anchor = useRef<number | null>(null);
  function changeZoom(scale: number) {
    const view = strip.current;
    if (view && scale !== zoom)
      anchor.current = fraction * view.scrollWidth - view.scrollLeft;
    setZoom(scale);
  }
  function seek(target: number) {
    const i = spans.findIndex((s) => s.endFrame > target);
    if (i < 0) return;
    const offset = target - spans[i].startFrame;
    setCursor({ id: board.shots[i].id, offset });
    if (select) select(i, offset / fps);
    else {
      setCutFrame(target);
      if (player.current) player.current.currentTime = target / fps;
    }
  }
  const left = span.startFrame / total;
  const right = span.endFrame / total;
  const currentFraction = useEffectEvent(() => fraction);
  useLayoutEffect(() => {
    const view = strip.current;
    if (!view) return;
    function reveal() {
      if (!view) return;
      const width = view.clientWidth * zoom;
      const fraction = currentFraction();
      const full = (right - left) * width <= view.clientWidth;
      const start = (full ? left : fraction) * width;
      const end = (full ? right : fraction) * width;
      if (start < view.scrollLeft) view.scrollLeft = Math.floor(start);
      else if (end > view.scrollLeft + view.clientWidth)
        view.scrollLeft = Math.ceil(end - view.clientWidth);
    }
    if (anchor.current !== null) {
      view.scrollLeft = currentFraction() * view.scrollWidth - anchor.current;
      anchor.current = null;
    } else reveal();
    // The observer's initial notification must preserve a deliberate zoom.
    let width = view.clientWidth;
    const observer = new ResizeObserver(() => {
      if (width === view.clientWidth) return;
      width = view.clientWidth;
      reveal();
    });
    observer.observe(view);
    return () => observer.disconnect();
  }, [left, right, zoom]);
  const time = (frames: number) => `${Number((frames / fps).toFixed(3))} s`;
  // Keep ticks on whole frames. Prefer whole seconds and simple subdivisions.
  const minimum = total / (20 * zoom);
  const step =
    minimum >= fps
      ? Math.ceil(minimum / fps) * fps
      : ([1, 2, 4, fps / 4, fps / 2, fps]
          .filter(Number.isInteger)
          .sort((a, b) => a - b)
          .find((n) => n >= minimum) ?? fps);
  const name = selected === undefined ? "Cut timeline" : "Planned timeline";
  return (
    <section className="sequence" aria-label={name}>
      <div className="sequence-controls">
        <strong>{name}</strong>
        <span>
          {time(frame)} / {time(total)} · Frame {frame} · {fps} fps
        </span>
        <button
          type="button"
          disabled={zoom === 1}
          onClick={() => changeZoom(zoom / 2)}
        >
          Zoom out
        </button>
        <span>{zoom}×</span>
        <button
          type="button"
          disabled={zoom >= 64}
          onClick={() => changeZoom(zoom * 2)}
        >
          Zoom in
        </button>
        <button type="button" onClick={() => changeZoom(1)}>
          Fit sequence
        </button>
      </div>
      <div ref={strip} className="sequence-scroll">
        <div className="sequence-track" style={{ width: `${zoom * 100}%` }}>
          <div className="sequence-ruler" aria-hidden="true">
            {Array.from(
              { length: Math.max(1, Math.ceil((total - minimum) / step)) },
              (_, i) => i * step,
            ).map((tick) => (
              <span key={tick} style={{ left: `${(tick / total) * 100}%` }}>
                {time(tick)}
              </span>
            ))}
          </div>
          <input
            type="range"
            aria-label="Playhead"
            aria-valuetext={`${time(frame)} · Frame ${frame}`}
            style={{ width: `calc(${(100 * (total - 1)) / total}% + 16px)` }}
            min={0}
            max={total - 1}
            value={frame}
            onChange={(e) => seek(e.currentTarget.valueAsNumber)}
          />
          <div className="sequence-clips">
            {spans.map(({ startFrame, endFrame }, i) => {
              const shot = board.shots[i];
              const label = `${i + 1}. ${shotTitle(shot)}`;
              return (
                <button
                  key={shot.id}
                  type="button"
                  aria-label={`Go to ${label}`}
                  title={`${label} · ${time(startFrame)}`}
                  aria-description={
                    marked?.includes(shot.id) ? "Marked for retake" : undefined
                  }
                  aria-current={selectedIndex === i ? "true" : undefined}
                  style={{
                    width: `${((endFrame - startFrame) / total) * 100}%`,
                  }}
                  onClick={() => seek(startFrame)}
                >
                  {thumbnail(i)}
                  <span>
                    {marked?.includes(shot.id) && "✓ "}
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
          {children}
          <div
            aria-hidden="true"
            className="sequence-head"
            style={{ left: `${fraction * 100}%` }}
          />
        </div>
      </div>
    </section>
  );
}
