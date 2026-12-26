import { type RefObject, useState } from "react";
import type { Cut, FilmState } from "../shared/film.ts";
import type { AudioReport } from "../shared/audio.ts";
import { api } from "./api.ts";
import "./audio.css";
import {
  hasSpeech,
  intentionalSilence,
  ambienceSource,
} from "../shared/audio.ts";
import { shotTitle } from "./shotTitle.ts";

const labels = { pass: "Pass", fail: "Fail", inconclusive: "Inconclusive" };

export function AudioReview({
  cut,
  player,
  busy,
  submit,
  candidates,
}: {
  cut: Cut;
  player: RefObject<HTMLVideoElement | null>;
  busy: boolean;
  submit: (data: Record<string, unknown>) => Promise<void>;
  candidates: FilmState["candidates"];
}) {
  const [report, setReport] = useState<AudioReport>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [index, selectShot] = useState(0);
  const shot = cut.board.shots[index];
  const edit =
    cut.mix && Object.hasOwn(cut.mix, shot.id) ? cut.mix[shot.id] : undefined;
  const speech = hasSpeech(cut.board, shot);
  const media = (i: number) =>
    i >= 0
      ? candidates?.[cut.board.shots[i].id]?.find(
          (t) => t.id === cut.takeIds[i],
        )?.media
      : undefined;
  const source = ambienceSource(cut, index, media(index - 1), media(index));
  async function check() {
    setPending(true);
    setError("");
    try {
      setReport(
        await api<AudioReport>(`/api/projects/${cut.projectId}/films`, {
          action: "audio-review",
          cutId: cut.id,
        }),
      );
    } catch (e) {
      setError(String(e));
    } finally {
      setPending(false);
    }
  }
  async function play(start: number) {
    const v = player.current;
    if (!v) return;
    v.currentTime = Math.max(0, start - 1);
    try {
      await v.play();
    } catch {
      setError("Press play on the cut to hear this interval.");
    }
  }
  return (
    <section className="audio-review" aria-label="Audio review">
      <button type="button" disabled={pending} onClick={check}>
        {pending ? "Checking locally…" : "Check audio"}
      </button>
      <details>
        <summary>Adjust sound</summary>
        <form
          key={shot.id}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            void submit({
              shotId: shot.id,
              gain: Number(form.get("gain")),
              fade: form.get("fade") ?? "none",
              carry: form.has("carry"),
            });
          }}
        >
          <fieldset disabled={busy}>
            <label>
              Mix shot
              <select
                value={index}
                onChange={(e) => selectShot(Number(e.target.value))}
              >
                {cut.board.shots.map((s, i) => (
                  <option key={s.id} value={i}>
                    {i + 1}. {shotTitle(s)}
                  </option>
                ))}
              </select>
            </label>
            {intentionalSilence(shot) ? (
              <>
                <small>
                  {edit?.mute
                    ? "Muted for intentional silence."
                    : "Intentional silence."}
                </small>
                {!speech && !edit?.mute && (
                  <button
                    type="button"
                    onClick={() => submit({ shotId: shot.id, mute: true })}
                  >
                    Mute for intentional silence
                  </button>
                )}
              </>
            ) : (
              <>
                <label>
                  Gain (dB)
                  <input
                    type="number"
                    name="gain"
                    min={speech ? -3 : -12}
                    max={speech ? 3 : 6}
                    defaultValue={edit?.gain ?? 0}
                    required
                  />
                </label>
                {speech ? (
                  <small>
                    Dialogue protected. Use up to ±3 dB and listen for
                    intelligibility.
                  </small>
                ) : (
                  <label>
                    Short fade
                    <select name="fade" defaultValue={edit?.fade ?? "none"}>
                      <option value="none">None</option>
                      <option value="in">In</option>
                      <option value="out">Out</option>
                      <option value="both">Both ends</option>
                    </select>
                  </label>
                )}
                {source && (
                  <>
                    <label className="retake-shot">
                      <input
                        type="checkbox"
                        name="carry"
                        defaultChecked={!!edit?.carryFrom}
                      />
                      Continue ambience from shot {index}
                    </label>
                    <small>
                      Listen to {(source.start / cut.settings.fps).toFixed(2)}–
                      {(source.end / cut.settings.fps).toFixed(2)} s of the
                      previous take for unwanted voices or effects.
                    </small>
                    <audio
                      controls
                      preload="none"
                      aria-label="Available ambience"
                      src={`/api/takes/${cut.takeIds[index - 1]}/media#t=${source.start / cut.settings.fps},${source.end / cut.settings.fps}`}
                    >
                      <track kind="captions" />
                    </audio>
                  </>
                )}
                <button type="submit">Apply sound</button>
              </>
            )}
            {edit && (
              <button
                type="button"
                onClick={() => submit({ shotId: shot.id, reset: true })}
              >
                Reset sound
              </button>
            )}
          </fieldset>
        </form>
      </details>
      {error && <p role="alert">{error}</p>}
      {report && (
        <>
          <p role="status">
            Audio · {labels[report.score.verdict]} · {report.score.evaluator}
            {report.status === "needs-attention" && " · Needs attention"}
            {report.transcriber?.scripted && " · Scripted transcription"}
          </p>
          <a
            download={`audio-${cut.id}.json`}
            href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify({ ...report, takeIds: cut.takeIds, revision: cut.board.revision, settings: cut.settings, mix: cut.mix }, null, 2))}`}
          >
            Download audio report
          </a>
          <ol>
            {report.findings.map(
              ({
                shot,
                start,
                end,
                expected,
                observed,
                kind,
                check,
                verdict,
              }) => (
                <li
                  key={`${shot}-${check}-${start}-${end}-${expected}`}
                  data-kind={kind}
                >
                  <strong>
                    Shot {shot} · {start.toFixed(2)}
                    {end > start && `–${end.toFixed(2)}`} s · {labels[verdict]}{" "}
                    · {check}
                  </strong>
                  <p>
                    {expected} · {observed}
                  </p>
                  <button type="button" onClick={() => play(start)}>
                    {start === end
                      ? `Play join ${shot - 1}–${shot}`
                      : `Play at ${start.toFixed(2)} s`}
                  </button>
                </li>
              ),
            )}
          </ol>
        </>
      )}
    </section>
  );
}
