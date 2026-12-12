import { TakeComparison } from "./TakeComparison.tsx";
import { useState } from "react";
import { cutTimeline, type Cut, type FilmState } from "../shared/film.ts";

export function CutEditor({
  cut,
  candidates,
  busy,
  submit,
  playhead,
}: {
  cut: Cut;
  playhead: () => number;
  candidates: FilmState["candidates"];
  busy: boolean;
  submit: (data: Record<string, unknown>) => Promise<void>;
}) {
  const [marked, mark] = useState<string[]>([]);
  const [shotId, review] = useState(cut.board.shots[0].id);

  const [seed, setSeed] = useState("same"),
    [selection, setSelection] = useState("compare");
  const index = cut.board.shots.findIndex((s) => s.id === shotId);

  const timeline = cutTimeline(cut);
  const span = timeline[index];
  const [seek, setSeek] = useState({ time: 0, serial: 0 });
  function selectPlayhead() {
    const frame = Math.floor(playhead() * cut.settings.fps);
    const found = timeline.findIndex((t) => frame < t.endFrame);
    const at = found < 0 ? timeline.length - 1 : found;
    const id = cut.board.shots[at].id;
    mark((previous) => (previous.includes(id) ? previous : [...previous, id]));
    review(id);
    setSeek({
      time:
        (timeline[at].head + frame - timeline[at].startFrame) /
        cut.settings.fps,
      serial: seek.serial + 1,
    });
  }
  return (
    <section className="cut-editor" aria-label="Cut editor">
      <div className="cut-tools">
        <h3>Retake shots</h3>
        <button type="button" onClick={selectPlayhead}>
          Select shot at playhead
        </button>
        <fieldset disabled={busy}>
          {cut.board.shots.map((shot, i) => (
            <label className="retake-shot" key={shot.id}>
              <input
                type="checkbox"
                aria-label={`Retake shot ${i + 1}`}
                checked={marked.includes(shot.id)}
                onChange={(e) =>
                  mark(
                    e.target.checked
                      ? [...marked, shot.id]
                      : marked.filter((id) => id !== shot.id),
                  )
                }
              />
              {i + 1}. {shot.action || shot.prompt}
            </label>
          ))}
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
          <button
            type="button"
            disabled={!marked.length}
            onClick={() =>
              submit({ action: "retake", shotIds: marked, seed, selection })
            }
          >
            Render selected shots
          </button>
        </fieldset>
      </div>
      <div className="cut-tools">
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
                {i + 1}. {s.action || s.prompt}
              </option>
            ))}
          </select>
        </label>
        <TakeComparison
          key={shotId + seek.serial}
          cut={cut}
          index={index}
          candidates={candidates}
          busy={busy}
          initialTime={seek.time}
          accept={(id) => submit({ action: "select", shotId, takeId: id })}
        />
        <form
          key={shotId}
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
            <label>
              Trim start (frames)
              <input
                type="number"
                min="0"
                max={span.frames - 1}
                defaultValue={span.head}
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
                defaultValue={span.tail}
                name="tail"
                required
              />
            </label>
            <button type="submit">Apply trims</button>
          </fieldset>
        </form>
      </div>
    </section>
  );
}
