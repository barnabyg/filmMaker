import { voiceLabel } from "../shared/voice-reference.ts";
import { useEffect, useRef, useState } from "react";
import {
  availableFrames,
  cutTimeline,
  type Cut,
  type FilmState,
} from "../shared/film.ts";

export function TakeComparison({
  reviewing,
  cut,
  index,
  candidates,
  busy,
  accept,
  initialTime,
  applyOffset,
}: {
  reviewing: boolean;
  cut: Cut;
  index: number;
  candidates: FilmState["candidates"];
  busy: boolean;
  accept: (id: string) => void;
  initialTime: number;
  applyOffset: (offset: number) => void;
}) {
  const current = cut.takeIds[index];
  const [candidate, choose] = useState(current);
  const [showDraft, compareDraft] = useState(false);
  const [side, setSide] = useState<0 | 1 | null>(null);
  useEffect(() => {
    if (!reviewing) setSide(null);
  }, [reviewing]);
  const player = useRef<HTMLVideoElement>(null);
  const seek = useRef(initialTime);
  const active = side === null ? index : Math.max(0, index - 1) + side;
  const timeline = cutTimeline(cut);
  const selected = timeline[index];
  const { fps } = cut.settings;
  const [draft, setDraft] = useState(String(selected.offset));
  const offset = Number(draft);
  const choice = candidates?.[cut.board.shots[index].id]?.find(
    (t) => t.id === candidate,
  );
  const media = choice?.media;
  const available = media ? availableFrames(media, fps) : 0;
  const maximum = available - selected.frames + selected.tail;
  const valid =
    draft !== "" &&
    Number.isInteger(offset) &&
    offset >= 0 &&
    offset <= maximum;
  const shift = valid ? offset - selected.offset : 0;
  function range(i: number) {
    const span = timeline[i];
    const delta = i === index ? shift : 0;
    return {
      start: (span.sourceStart + delta) / fps,
      end: (span.sourceEnd + delta) / fps,
    };
  }
  const span = range(active);
  const id =
    showDraft && choice?.draftTakeId
      ? choice.draftTakeId
      : active === index
        ? candidate
        : cut.takeIds[active];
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
            // Compare at the same position in the saved cut. A pending
            // offset only previews the current take until explicitly applied.
            seek.current = (player.current?.currentTime ?? start) - shift / fps;
            setDraft(String(selected.offset));
            compareDraft(false);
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
      {choice?.voices?.map((voice, i) => (
        <small key={voice.memberId}>
          {voiceLabel(voice, i)} · {voice.asset.sha256.slice(0, 12)}
        </small>
      ))}
      <video
        ref={player}
        key={`${id}-${side}-${shift}`}
        aria-label="Take comparison player"
        src={`/api/takes/${id}/media?preview=${cut.id}#t=${start},${end}`}
        controls
        preload={reviewing ? "auto" : "none"}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          v.currentTime = Math.max(
            start,
            Math.min(seek.current, end - 1 / fps, v.duration),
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
              video.currentTime = Math.max(start, end - 1 / fps);
            }
          }
        }}
        onEnded={nextSide}
      >
        <track kind="captions" />
      </video>
      <div>
        {choice?.draftTakeId && side === null && (
          <button
            type="button"
            onClick={() => {
              seek.current = player.current?.currentTime ?? start;
              compareDraft(!showDraft);
            }}
          >
            {showDraft ? "Show final" : "Show approved draft"}
          </button>
        )}
        {!showDraft && cut.takeIds.length > 1 && (
          <button
            type="button"
            onClick={() => changeSide(side === null ? 0 : null)}
          >
            {side === null ? "Loop join" : "Stop looping"}
          </button>
        )}
        <button
          type="button"
          disabled={busy || showDraft || candidate === current || !valid}
          onClick={() => accept(candidate)}
        >
          Use this take
        </button>
      </div>
      {(maximum > 0 ||
        selected.offset > 0 ||
        (candidate !== current && !valid)) && (
        <fieldset
          className="source-offset"
          disabled={busy || showDraft || side !== null || candidate !== current}
        >
          <label>
            Source offset (frames)
            <input
              type="number"
              min={0}
              max={Math.max(0, maximum)}
              value={draft}
              onChange={(e) => {
                seek.current = 0;
                setDraft(e.target.value);
              }}
            />
          </label>
          <button
            type="button"
            disabled={!valid || offset === selected.offset}
            onClick={() => applyOffset(offset)}
          >
            Apply source offset
          </button>
          {valid ? (
            <small>
              <span>
                Showing {Number(range(index).start.toFixed(3))}–
                {Number(range(index).end.toFixed(3))} s of{" "}
                {Number((available / fps).toFixed(3))} s
              </span>{" "}
              · Offset 0–{maximum} frames
            </small>
          ) : (
            <small>
              {candidate !== current
                ? "This take is shorter than the selected interval."
                : `Choose a whole offset from 0 to ${Math.max(0, maximum)} frames.`}
            </small>
          )}
        </fieldset>
      )}
    </>
  );
}
