import { useEffect, useRef, useState } from "react";
import { cutTimeline, type Cut, type FilmState } from "../shared/film.ts";

export function TakeComparison({
  reviewing,
  cut,
  index,
  candidates,
  busy,
  accept,
  initialTime,
}: {
  reviewing: boolean;
  cut: Cut;
  index: number;
  candidates: FilmState["candidates"];
  busy: boolean;
  accept: (id: string) => void;
  initialTime: number;
}) {
  const current = cut.takeIds[index];
  const [candidate, choose] = useState(current);
  const [side, setSide] = useState<0 | 1 | null>(null);
  useEffect(() => {
    if (!reviewing) setSide(null);
  }, [reviewing]);
  const player = useRef<HTMLVideoElement>(null);
  const seek = useRef(initialTime);
  const active = side === null ? index : Math.max(0, index - 1) + side;
  const timeline = cutTimeline(cut);
  function range(i: number) {
    const span = timeline[i];
    return {
      start: span.head / cut.settings.fps,
      end: (span.head + span.endFrame - span.startFrame) / cut.settings.fps,
    };
  }
  const span = range(active);
  const id = active === index ? candidate : cut.takeIds[active];
  const start = side === 0 ? Math.max(span.start, span.end - 0.5) : span.start;
  const end = side === 1 ? Math.min(span.start + 0.5, span.end) : span.end;
  function changeSide(next: 0 | 1 | null) {
    const first = range(Math.max(0, index - 1));
    seek.current = next === 0 ? Math.max(first.start, first.end - 0.5) : 0;
    setSide(next);
  }
  function nextSide() {
    if (side !== null) changeSide(side === 0 ? 1 : 0);
  }
  return (
    <>
      <label>
        Review take
        <select
          value={candidate}
          onChange={(e) => {
            seek.current = player.current?.currentTime ?? start;
            choose(e.target.value);
          }}
        >
          {candidates?.[cut.board.shots[index].id]?.map((t, i) => (
            <option key={t.id} value={t.id}>
              {i + 1}
              {t.id === current ? " · in cut" : ""} · seed {t.seed}
            </option>
          ))}
        </select>
      </label>
      <video
        ref={player}
        key={`${id}-${side}`}
        aria-label="Take comparison player"
        src={`/api/takes/${id}/media`}
        controls
        preload="auto"
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          v.currentTime = Math.max(
            start,
            Math.min(seek.current, end, v.duration),
          );
          if (reviewing && side !== null)
            void v.play().catch(() => setSide(null));
        }}
        onTimeUpdate={(e) => {
          const video = e.currentTarget;
          if (video.currentTime < start) video.currentTime = start;
          if (video.currentTime >= end) {
            if (side !== null) nextSide();
            else {
              video.pause();
              if (video.currentTime > end) video.currentTime = end;
            }
          }
        }}
        onEnded={nextSide}
      >
        <track kind="captions" />
      </video>
      <div>
        {cut.takeIds.length > 1 && (
          <button
            type="button"
            onClick={() => changeSide(side === null ? 0 : null)}
          >
            {side === null ? "Loop join" : "Stop looping"}
          </button>
        )}
        <button
          type="button"
          disabled={busy || candidate === current}
          onClick={() => accept(candidate)}
        >
          Use this take
        </button>
      </div>
    </>
  );
}
