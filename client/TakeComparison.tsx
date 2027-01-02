import { voiceLabel } from "../shared/voice-reference.ts";
import { playbackFrame } from "./playbackFrame.ts";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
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
  proposed,
  filmPlayer,
  applyOffset,
}: {
  reviewing: boolean;
  cut: Cut;
  index: number;
  candidates: FilmState["candidates"];
  busy: boolean;
  accept: (id: string) => void;
  proposed: { head: number; tail: number };
  filmPlayer: RefObject<HTMLVideoElement | null>;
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
  // Metadata and trim changes can clamp the preview to an earlier frame.
  // Only a seek originating in the preview controls should move the cut.
  const syncTarget = useRef<number | null>(null);
  const seekPreview = useCallback(
    (video: HTMLVideoElement, seconds: number) => {
      syncTarget.current = seconds;
      video.currentTime = seconds;
    },
    [],
  );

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

  // Full H3 cuts adopt a replacement's measured duration on selection.
  const candidateFrames =
    cut.board.fullTakes &&
    candidate !== current &&
    cut.h3Durations?.[current] !== undefined &&
    media?.frames &&
    media.fps
      ? cutTimeline({
          ...cut,
          takeIds: cut.takeIds.map((take, i) =>
            i === index ? candidate : take,
          ),
          h3Durations: {
            ...cut.h3Durations,
            [candidate]: media.frames / media.fps,
          },
        })[index].frames
      : selected.frames;
  const maximum = available - candidateFrames + selected.tail;
  const valid =
    draft !== "" &&
    Number.isInteger(offset) &&
    offset >= 0 &&
    offset <= maximum &&
    candidateFrames > selected.head + selected.tail;
  const shift = valid ? offset - selected.offset : 0;
  function range(i: number) {
    const span = timeline[i];
    if (
      i === index &&
      proposed.head >= 0 &&
      proposed.tail >= 0 &&
      proposed.head + proposed.tail < candidateFrames
    )
      return {
        start: (span.offset + shift + proposed.head) / fps,
        end: (span.offset + shift + candidateFrames - proposed.tail) / fps,
      };
    return {
      start: span.sourceStart / fps,
      end: span.sourceEnd / fps,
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
    filmPlayer.current?.pause();
    setSide(next);
  }
  function nextSide() {
    if (side !== null) changeSide(side === 0 ? 1 : 0);
  }

  const [unavailable, setUnavailable] = useState(false);
  const { startFrame, endFrame } = selected;
  const sourceFrame = Math.round(start * fps);
  function seekCut() {
    const film = filmPlayer.current,
      video = player.current;
    if (!film || !video || !reviewing || side !== null) return;
    const target = syncTarget.current;
    if (!video.seeking) syncTarget.current = null;
    if (target !== null && Math.abs(video.currentTime - target) < 0.0001)
      return;
    if (!film.paused || !video.paused || film.seeking) return;
    const relative = playbackFrame(video.currentTime, fps) - sourceFrame;
    const frame = startFrame + relative;
    if (
      relative >= 0 &&
      frame < endFrame &&
      Math.abs(film.currentTime - frame / fps) > 0.0001
    )
      film.currentTime = frame / fps;
  }
  function step(direction: number) {
    const film = filmPlayer.current;
    if (!film) return;
    film.pause();
    film.currentTime =
      Math.min(
        endFrame - 1,
        Math.max(startFrame, playbackFrame(film.currentTime, fps) + direction),
      ) / fps;
  }
  useEffect(() => {
    const film = filmPlayer.current,
      video = player.current;
    if (!film || !video || !reviewing || side !== null) return;
    let animation = 0;
    const sync = () => {
      const frame = playbackFrame(film.currentTime, fps);
      const relative = frame - startFrame;
      const source = sourceFrame + relative;
      const missing =
        !!video.error ||
        relative < 0 ||
        frame >= endFrame ||
        source >= available ||
        source >= Math.round(end * fps) ||
        source >= video.duration * fps;
      setUnavailable(missing);
      if (!video.readyState) return;
      if (missing) {
        video.pause();
        return;
      }
      const time = source / fps;
      if (Math.abs(video.currentTime - time) > (film.paused ? 0.0001 : 1 / fps))
        seekPreview(video, time);
      if (film.paused) video.pause();
      else if (video.paused) void video.play().catch(() => {});
    };
    const follow = () => {
      cancelAnimationFrame(animation);
      sync();
      if (!film.paused) animation = requestAnimationFrame(follow);
    };
    const playCut = () => {
      if (film.paused) {
        void film.play().catch(() => {});
      }
    };
    const pauseCut = () => {
      const frame = playbackFrame(film.currentTime, fps);
      if (
        !film.paused &&
        frame >= startFrame &&
        frame < endFrame &&
        playbackFrame(video.currentTime, fps) < Math.round(end * fps) &&
        !video.ended
      )
        film.pause();
    };

    for (const event of ["seeked", "seeking", "play", "pause"])
      film.addEventListener(event, follow);
    video.addEventListener("play", playCut);
    video.addEventListener("pause", pauseCut);
    video.addEventListener("loadeddata", follow);
    follow();
    return () => {
      cancelAnimationFrame(animation);
      for (const event of ["seeked", "seeking", "play", "pause"])
        film.removeEventListener(event, follow);
      video.removeEventListener("play", playCut);
      video.removeEventListener("pause", pauseCut);
      video.removeEventListener("loadeddata", follow);
      video.pause();
    };
  }, [
    seekPreview,
    filmPlayer,
    reviewing,
    side,
    fps,
    startFrame,
    endFrame,
    sourceFrame,
    end,
    available,
  ]);
  return (
    <>
      <label>
        Review take
        <select
          value={candidate}
          onChange={(e) => {
            // Compare at the same position in the saved cut. A pending
            // offset only previews the current take until explicitly applied.
            setDraft(String(selected.offset));
            setSide(null);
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
        <small key={voice.memberId}>{voiceLabel(voice, i)}</small>
      ))}
      <div className="candidate-screen">
        <video
          ref={player}
          key={side}
          aria-label="Take comparison player"
          src={`/api/takes/${id}/media?preview=${cut.id}#t=${start},${end}`}
          controls
          muted={side === null}
          onError={() => setUnavailable(true)}
          preload={reviewing ? "auto" : "none"}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            const relative =
              playbackFrame(filmPlayer.current?.currentTime ?? 0, fps) -
              startFrame;
            seekPreview(
              v,
              side === null && relative >= 0 && relative < endFrame - startFrame
                ? Math.min(start + relative / fps, end - 1 / fps, v.duration)
                : start,
            );
            if (reviewing && side !== null)
              void v.play().catch(() => setSide(null));
          }}
          onSeeked={(e) => {
            if (e.currentTarget.readyState >= 2) seekCut();
          }}
          onTimeUpdate={(e) => {
            const video = e.currentTarget;
            if (video.currentTime < start) seekPreview(video, start);
            if (video.currentTime >= end) {
              if (side !== null) nextSide();
              else {
                video.pause();
                seekPreview(video, Math.max(start, end - 1 / fps));
              }
            }
          }}
          onEnded={nextSide}
        >
          <track kind="captions" />
        </video>
        {side === null && unavailable && (
          <p>Candidate unavailable at this frame</p>
        )}
      </div>
      <div className="comparison-actions">
        <button type="button" disabled={side !== null} onClick={() => step(-1)}>
          Previous frame
        </button>
        <button type="button" disabled={side !== null} onClick={() => step(1)}>
          Next frame
        </button>
        {choice?.draftTakeId && side === null && (
          <button
            type="button"
            onClick={() => {
              // Changing the source cancels an outstanding seeked event.
              if (player.current?.seeking) seekCut();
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
                if (filmPlayer.current)
                  filmPlayer.current.currentTime = startFrame / fps;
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
