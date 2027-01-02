import { cutPreview } from "./cutPreview.ts";
import { playbackFrame } from "./playbackFrame.ts";
import { visualChecks, type VisualReview } from "../shared/visual-review.ts";
import { RetakeFrame } from "./RetakeFrame.tsx";
import { createPortal } from "react-dom";
import "./comparison.css";
import type { ReviewTab } from "./ReviewTabs.tsx";
import { hasSpeech, type AudioReport } from "../shared/audio.ts";
import { shotTitle } from "./shotTitle.ts";
import { TakeComparison } from "./TakeComparison.tsx";
import {
  Fragment,
  type RefObject,
  type ReactNode,
  useRef,
  useState,
} from "react";
import { cutTimeline, type Cut, type FilmState } from "../shared/film.ts";

export type ReorderCut = (id: string, board: Cut["board"]) => ReactNode;
export function CutEditor({
  tab,
  audio,
  picture,
  reorderCut,
  impacts,
  reviewing,
  cut,
  locked,
  marked,
  mark,
  candidates,
  busy,
  submit,
  filmPlayer,
  trimPanel,
}: {
  tab: ReviewTab;
  audio?: AudioReport;
  picture?: VisualReview;
  reorderCut: ReorderCut;
  impacts: ReactNode;
  reviewing: boolean;
  cut: Cut;
  locked: Set<string>;
  marked: string[];
  mark: (id: string, checked: boolean) => void;
  trimPanel: HTMLDivElement | null;
  filmPlayer: RefObject<HTMLVideoElement | null>;
  candidates: FilmState["candidates"];
  busy: boolean;
  submit: (data: Record<string, unknown>) => Promise<void>;
}) {
  const [shotId, review] = useState(cut.board.shots[0].id);

  const [seed, setSeed] = useState("same"),
    [selection, setSelection] = useState("compare");
  const index = cut.board.shots.findIndex((s) => s.id === shotId);

  const timeline = cutTimeline(cut);
  const span = timeline[index];
  const [trim, setTrim] = useState<{
    id: string;
    head: number;
    tail: number;
  }>();
  const proposed = trim?.id === shotId ? trim : span;
  const { fps } = cut.settings;
  // Transcription times refer to the assembled cut, including earlier trims.
  const from = (span.startFrame + proposed.head - span.head) / fps;
  const to = (span.endFrame - proposed.tail + span.tail) / fps;
  const lines =
    audio?.findings.filter((f) => f.shot === index + 1 && f.check === "line") ??
    [];
  const clipped = lines.find(
    (f) =>
      f.located && (f.located.start < from - 1e-6 || f.located.end > to + 1e-6),
  );
  const [reset, resetPreview] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const preview = cutPreview(cut);
  function selectPlayhead() {
    const frame = playbackFrame(filmPlayer.current?.currentTime ?? 0, fps);
    const found = timeline.findIndex((t) => frame < t.endFrame);
    const at = found < 0 ? timeline.length - 1 : found;
    const id = cut.board.shots[at].id;
    if (!locked.has(id)) mark(id, true);
    // Updating the review position can wrap the reorder controls and resize the list.
    requestAnimationFrame(() =>
      list.current?.children[at]?.scrollIntoView({ block: "nearest" }),
    );
    review(id);
    resetPreview((n) => n + 1);
  }
  return (
    <section
      hidden={tab !== "Retakes" && tab !== "Compare & trim"}
      className="cut-editor"
      aria-label="Cut editor"
    >
      {tab === "Retakes" && impacts}
      <div
        hidden={!!impacts || tab !== "Retakes"}
        className="production-pane cut-tools retakes"
      >
        <h3>Retake shots from this cut</h3>
        <button type="button" disabled={busy} onClick={selectPlayhead}>
          Select shot at playhead
        </button>
        <div ref={list} tabIndex={-1} className="retake-list">
          {cut.board.shots.map((shot, i) => {
            const assessment = picture?.assessments?.[i];
            const issue =
              assessment &&
              visualChecks([assessment]).find((c) => c.verdict === "fail");
            const problem = audio?.findings.find(
              (f) => f.shot === i + 1 && f.kind === "problem",
            );
            return (
              <label className="retake-shot" key={shot.id}>
                <input
                  type="checkbox"
                  aria-label={`Retake shot ${i + 1}`}
                  disabled={busy || locked.has(shot.id)}
                  onFocus={(e) =>
                    e.currentTarget
                      .closest("label")
                      ?.scrollIntoView({ block: "nearest" })
                  }
                  aria-describedby={`retake-info-${shot.id}`}
                  checked={marked.includes(shot.id)}
                  onChange={(e) => mark(shot.id, e.target.checked)}
                />
                {tab === "Retakes" && (
                  <RetakeFrame
                    shot={i + 1}
                    src={preview(cut.takeIds[i], true)}
                  />
                )}
                <span id={`retake-info-${shot.id}`}>
                  {i + 1}. {shotTitle(shot)}
                  {locked.has(shot.id) && " · Locked"}
                  {issue && <small>Picture · {issue.observation}</small>}
                  {problem && <small>Audio · {problem.observed}</small>}
                </span>
              </label>
            );
          })}
        </div>
        <fieldset disabled={busy}>
          <div className="retake-options">
            <label>
              Retake seed
              <select value={seed} onChange={(e) => setSeed(e.target.value)}>
                <option value="same">Same seed</option>
                <option value="fresh">Fresh seed</option>
              </select>
            </label>
            <label>
              After batch succeeds
              <select
                value={selection}
                onChange={(e) => setSelection(e.target.value)}
              >
                <option value="compare">Compare first</option>
                <option value="automatic">Use all new takes</option>
              </select>
            </label>
          </div>
          <button
            type="button"
            disabled={!marked.length}
            onClick={() =>
              submit({ action: "retake", shotIds: marked, seed, selection })
            }
          >
            Render {marked.length} marked{" "}
            {marked.length === 1 ? "shot" : "shots"}
          </button>
        </fieldset>
        {reorderCut(shotId, cut.board)}
      </div>
      <div
        hidden={tab !== "Compare & trim"}
        className="production-pane cut-tools comparison"
      >
        <label>
          Review shot
          <select
            value={shotId}
            onChange={(e) => {
              review(e.target.value);
              const film = filmPlayer.current;
              if (film) {
                film.pause();
                film.currentTime =
                  timeline[e.target.selectedIndex].startFrame / fps;
              }
              setTrim(undefined);
            }}
          >
            {cut.board.shots.map((s, i) => (
              <option key={s.id} value={s.id}>
                {i + 1}. {shotTitle(s)}
              </option>
            ))}
          </select>
        </label>
        <details>
          <summary>Prompt for shot {index + 1}</summary>
          <div className="prompt-text">{cut.board.shots[index].prompt}</div>
        </details>
        <TakeComparison
          key={shotId + reset}
          cut={cut}
          index={index}
          candidates={candidates}
          busy={busy}
          reviewing={reviewing}
          proposed={proposed}
          filmPlayer={filmPlayer}
          applyOffset={(offset) => submit({ action: "offset", shotId, offset })}
          accept={(id) => submit({ action: "select", shotId, takeId: id })}
        />
        {trimPanel &&
          createPortal(
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void submit({
                  action: "trim",
                  shotId,
                  head: Number(form.get("head")),
                  tail: Number(form.get("tail")),
                });
              }}
            >
              <fieldset disabled={busy}>
                <legend>
                  Trim shot {index + 1} at {cut.settings.fps} fps
                </legend>
                <div className="trim-fields">
                  {(["head", "tail"] as const).map((edge) => {
                    const start = edge === "head";
                    const value = proposed[edge];
                    const max =
                      span.frames -
                      1 -
                      (proposed[start ? "tail" : "head"] || 0);
                    function change(input: HTMLInputElement) {
                      setTrim({
                        id: shotId,
                        head: proposed.head,
                        tail: proposed.tail,
                        [edge]: input.valueAsNumber,
                      });
                    }
                    return (
                      <Fragment key={edge}>
                        <label>
                          {start ? "Trim start (frames)" : "Trim end (frames)"}
                          <input
                            type="number"
                            min="0"
                            max={max}
                            name={edge}
                            required
                            value={Number.isNaN(value) ? "" : value}
                            onChange={(e) => change(e.target)}
                          />
                        </label>
                        <input
                          type="range"
                          aria-label={
                            start ? "Start trim handle" : "End trim handle"
                          }
                          min="0"
                          max={max}
                          value={value || 0}
                          onChange={(e) => change(e.target)}
                        />
                      </Fragment>
                    );
                  })}
                </div>
                {hasSpeech(cut.board, cut.board.shots[index]) && (
                  <p role="status">
                    {clipped?.located
                      ? `This trim may cut speech detected at ${clipped.located.start.toFixed(2)}–${clipped.located.end.toFixed(2)} s in the current film. Listen before applying.`
                      : !audio
                        ? "Speech can fall outside the planned times. Run Check audio before trimming."
                        : !lines.length ||
                            lines.some((f) => !f.located || f.words !== "pass")
                          ? "Speech timing is uncertain. Listen to both ends before trimming."
                          : "The trim keeps the detected speech intervals. Verify by ear."}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setTrim(undefined);
                    resetPreview((n) => n + 1);
                  }}
                >
                  Cancel preview
                </button>
                <button type="submit">Apply trims</button>
              </fieldset>
            </form>,
            trimPanel,
          )}
      </div>
    </section>
  );
}
