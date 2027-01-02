import type { ReviewTab } from "./ReviewTabs.tsx";
import { hasSpeech, type AudioReport } from "../shared/audio.ts";
import { shotTitle } from "./shotTitle.ts";
import { TakeComparison } from "./TakeComparison.tsx";
import { type ReactNode, useState } from "react";
import { cutTimeline, type Cut, type FilmState } from "../shared/film.ts";

export type ReorderCut = (id: string, board: Cut["board"]) => ReactNode;
export function CutEditor({
  tab,
  audio,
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
  playhead,
}: {
  tab?: ReviewTab;
  audio?: AudioReport;
  reorderCut: ReorderCut;
  impacts: ReactNode;
  reviewing: boolean;
  cut: Cut;
  locked: Set<string>;
  marked: string[];
  mark: (id: string, checked: boolean) => void;
  playhead: () => number;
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
  const [seek, setSeek] = useState({ time: 0, serial: 0 });
  function selectPlayhead() {
    const frame = Math.floor(playhead() * cut.settings.fps);
    const found = timeline.findIndex((t) => frame < t.endFrame);
    const at = found < 0 ? timeline.length - 1 : found;
    const id = cut.board.shots[at].id;
    if (!locked.has(id)) mark(id, true);
    review(id);
    setSeek({
      time:
        (timeline[at].sourceStart +
          Math.min(frame, timeline[at].endFrame - 1) -
          timeline[at].startFrame) /
        cut.settings.fps,
      serial: seek.serial + 1,
    });
  }
  return (
    <section
      hidden={!!tab && tab !== "Retakes" && tab !== "Compare & trim"}
      className="cut-editor"
      aria-label="Cut editor"
    >
      {(!tab || tab === "Retakes") && impacts}
      <div
        hidden={!!impacts || (!!tab && tab !== "Retakes")}
        className="production-pane cut-tools retakes"
      >
        <h3>Retake shots from this cut</h3>
        <button type="button" onClick={selectPlayhead}>
          Select shot at playhead
        </button>
        <fieldset disabled={busy}>
          <div className="retake-list">
            {cut.board.shots.map((shot, i) => (
              <label className="retake-shot" key={shot.id}>
                <input
                  type="checkbox"
                  aria-label={`Retake shot ${i + 1}`}
                  disabled={locked.has(shot.id)}
                  checked={marked.includes(shot.id)}
                  onChange={(e) => mark(shot.id, e.target.checked)}
                />
                {i + 1}. {shotTitle(shot)}
                {locked.has(shot.id) && " · Locked"}
              </label>
            ))}
          </div>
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
        hidden={!!tab && tab !== "Compare & trim"}
        className="production-pane cut-tools comparison"
      >
        <h3>Compare takes</h3>
        <label>
          Review shot
          <select
            value={shotId}
            onChange={(e) => {
              review(e.target.value);
              setSeek({ time: 0, serial: seek.serial + 1 });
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
          key={shotId + seek.serial}
          cut={cut}
          index={index}
          candidates={candidates}
          busy={busy}
          reviewing={reviewing}
          initialTime={seek.time}
          applyOffset={(offset) => submit({ action: "offset", shotId, offset })}
          accept={(id) => submit({ action: "select", shotId, takeId: id })}
        />
        <form
          key={shotId}
          onChange={(event) => {
            const data = new FormData(event.currentTarget);
            setTrim({
              id: shotId,
              head: Number(data.get("head")),
              tail: Number(data.get("tail")),
            });
          }}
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
              <label>
                Trim start (frames)
                <input
                  type="number"
                  min="0"
                  max={span.frames - 1}
                  defaultValue={proposed.head}
                  name="head"
                  required
                />
              </label>
              <label>
                Trim end (frames)
                <input
                  type="number"
                  min="0"
                  max={span.frames - 1}
                  defaultValue={proposed.tail}
                  name="tail"
                  required
                />
              </label>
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
            <button type="submit">Apply trims</button>
          </fieldset>
        </form>
      </div>
    </section>
  );
}
