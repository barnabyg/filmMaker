import { type RefObject, useState, useEffect, useRef } from "react";
import { api } from "./api.ts";
import { cutTimeline, type Cut, type FilmState } from "../shared/film.ts";
import type { CutChecks } from "./useCutChecks.ts";
import "./audio.css";
import {
  hasSpeech,
  intentionalSilence,
  ambienceSource,
} from "../shared/audio.ts";
import { shotTitle } from "./shotTitle.ts";

import { verdictLabels as labels } from "../shared/review-score.ts";

export function AudioReview({
  assessment,
  cut,
  player,
  busy,
  submit,
  candidates,
}: {
  assessment: CutChecks["audio"];
  cut: Cut;
  player: RefObject<HTMLVideoElement | null>;
  busy: boolean;
  submit: (data: Record<string, unknown>) => Promise<void>;
  candidates: FilmState["candidates"];
}) {
  const { report, pending } = assessment;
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
  async function play(start: number) {
    setError("");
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
      <button type="button" disabled={pending} onClick={assessment.run}>
        {pending ? "Checking locally…" : "Check audio"}
      </button>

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
                <details>
                  <summary>Fades and ambience</summary>
                  <label>
                    Short fade
                    <select name="fade" defaultValue={edit?.fade ?? "none"}>
                      <option value="none">None</option>
                      <option value="in">In</option>
                      <option value="out">Out</option>
                      <option value="both">Both ends</option>
                    </select>
                  </label>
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
                        Listen to {(source.start / cut.settings.fps).toFixed(2)}
                        –{(source.end / cut.settings.fps).toFixed(2)} s of the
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
                </details>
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

      {error && <p role="alert">{error}</p>}
      {assessment.error && (
        <p role="alert">Sound · Inconclusive · {assessment.error}</p>
      )}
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

function envelope(peaks: number[]) {
  const peak = Math.max(...peaks);
  const label = peak
    ? (peak < 32768 * 10 ** (-50 / 20) ? "Near silence · " : "") +
      `Peak ${(20 * Math.log10(peak / 32768)).toFixed(1)} dBFS`
    : "Silent";
  // Square-root scaling makes quiet material visible without normalising
  // each shot to its loudest sample.
  const points = peaks.map(
    (p, i) => `${i},${Math.round(Math.sqrt(p / 32768) * 100)}`,
  );
  return {
    label,
    path: `M0,0 L${points.join(" ")} L${peaks.length},0 Z`,
    bins: peaks.length,
  };
}

// The parent timeline is keyed by cut. Keep one request across tab changes.
export function CutWaveform({ cut, active }: { cut: Cut; active: boolean }) {
  const requested = useRef(false);
  const [waves, setWaves] = useState<ReturnType<typeof envelope>[] | null>();
  useEffect(() => {
    if (!active || requested.current) return;
    requested.current = true;
    setWaves(undefined);
    void api<number[][]>(`/api/films/${cut.id}/waveform`)
      .then((data) => setWaves(data.map(envelope)))
      .catch(() => {
        requested.current = false;
        setWaves(null);
      });
  }, [active, cut.id]);
  if (!active) return null;
  const spans = cutTimeline(cut);
  const total = spans.at(-1)?.endFrame ?? 1;
  return (
    <div className="cut-waveform">
      {waves ? (
        waves.map(({ label, path, bins }, i) => {
          const { startFrame, endFrame } = spans[i];
          return (
            <div
              key={cut.board.shots[i].id}
              style={{ width: `${(100 * (endFrame - startFrame)) / total}%` }}
            >
              <span>{label}</span>
              <svg
                role="img"
                aria-label={`Shot ${i + 1} waveform · ${label}`}
                width="100%"
                viewBox={`0 -100 ${bins} 200`}
                preserveAspectRatio="none"
              >
                <title>{label}</title>
                <path d={path} />
                <path transform="scale(1,-1)" d={path} />
              </svg>
            </div>
          );
        })
      ) : (
        <span>
          {waves === null
            ? "Waveform unavailable. Playback and mixing are still available. Reopen Audio to retry."
            : "Reading audio…"}
        </span>
      )}
    </div>
  );
}
