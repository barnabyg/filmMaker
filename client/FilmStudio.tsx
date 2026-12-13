import { createPortal } from "react-dom";
import type { Navigation } from "./Stages.tsx";
import { CheckField } from "./CheckField.tsx";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  defaultExport,
  type FilmState,
  type ExportSettings,
} from "../shared/film.ts";
import { FilmJob } from "./FilmJob.tsx";
import { CutEditor } from "./CutEditor.tsx";
import { api } from "./api.ts";
export function FilmStudio({
  navigation: { stage, setCutReady },
  projectId,
  check,
  checkSummary,
  bar,
  disabled,
  workflow,
  onOutput,
  marked,
  mark,
  revision,
  dirty,
  generationBlocker,
  onGenerationFailure,
  saveMessage,
  save,
}: {
  navigation: Navigation;
  projectId: string;
  onOutput: (settings: ExportSettings) => void;
  marked: string[];
  mark: (id: string, checked: boolean) => void;
  bar: HTMLDivElement | null;
  disabled: boolean;
  workflow: string;
  checkSummary?: ReactNode;
  check?: (settings: ExportSettings) => Promise<void>;
  revision: number;
  dirty: boolean;
  generationBlocker: string;
  onGenerationFailure: (error: unknown) => Promise<void>;
  saveMessage: string;
  save: () => Promise<void>;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const endpoint = `/api/projects/${projectId}/films`;
  const [film, setFilm] = useState<FilmState>({});
  const [settings, change] = useState<ExportSettings | null>(null);
  const [error, setError] = useState("");
  const [editReview, setReview] = useState<{
    data: Record<string, unknown>;
    affected: NonNullable<FilmState["affected"]>;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const state = await api<FilmState>(endpoint);
        if (active) {
          setFilm(state);
          setLoaded(true);
        }
      } catch (e) {
        if (active) setError(String(e));
      } finally {
        if (active) timer = setTimeout(refresh, 800);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [endpoint]);
  const { current, latest } = film;
  useEffect(() => setCutReady(!!current), [current, setCutReady]);
  const review =
    editReview ??
    (film.boardEdit && current
      ? {
          data: {
            action: "storyboard",
            cutId: current.id,
            revision: film.boardEdit.revision,
          },
          affected: film.boardEdit.affected,
        }
      : null);
  const output = settings ?? latest?.settings ?? defaultExport;
  const { width, height, fps } = output;
  useEffect(
    () => onOutput({ width, height, fps }),
    [onOutput, width, height, fps],
  );
  const busy =
    pending ||
    latest?.status === "rendering" ||
    latest?.status === "assembling";
  const blocker = !loaded
    ? error || "Loading film export."
    : busy
      ? "Wait for the current film job to finish."
      : generationBlocker;
  const needsSave = !blocker && (dirty || revision < 1);
  const reason =
    blocker ||
    (needsSave
      ? saveMessage || "Save the storyboard before generating this film."
      : "");
  async function submit(
    data: Record<string, unknown>,
    onFailure: (error: unknown) => void | Promise<void> = (error) =>
      setError(String(error)),
  ) {
    setPending(true);
    setError("");
    try {
      const result = await api<FilmState>(endpoint, data);
      if (result.affected?.length)
        setReview({ data, affected: result.affected });
      else {
        setReview(null);
        setFilm(result);
      }
    } catch (e) {
      await onFailure(e);
    } finally {
      setPending(false);
    }
  }
  return (
    <section aria-label="Film export">
      <h2>{stage === "Review & export" ? "Review & export" : "Film export"}</h2>
      <div hidden={stage !== "Review & export"}>
        {loaded && !current && (
          <p>
            No cut yet. Generate a film from your saved storyboard to review it
            here.
          </p>
        )}
        {current && (
          <>
            <video
              ref={player}
              key={current.id}
              aria-label="Film player"
              src={`/api/films/${current.id}/media`}
              controls
              preload="metadata"
            >
              <track kind="captions" />
            </video>
            <p>
              Cut {current.id} · storyboard revision {current.board.revision} ·{" "}
              {current.settings.width} × {current.settings.height} ·{" "}
              {current.settings.fps} fps
            </p>
            <a
              href={`/api/films/${current.id}/media`}
              download={`cut-${current.id}.mp4`}
            >
              Download film
            </a>
          </>
        )}
        {current && (
          <CutEditor
            key={current.id}
            cut={current}
            marked={marked.filter((id) =>
              current.board.shots.some((s) => s.id === id),
            )}
            mark={mark}
            playhead={() => player.current?.currentTime ?? 0}
            candidates={film.candidates}
            busy={busy || review?.data.cutId === current.id}
            submit={(data) => submit({ ...data, cutId: current.id })}
          />
        )}
        {review && current?.id === review.data.cutId && (
          <section aria-label="Affected continuations">
            <h3>Affected continuations</h3>
            <ul>
              {review.affected.map((item) => (
                <li key={item.shot}>
                  Shot {item.shot} · {item.title} used frame{" "}
                  {item.consumed.frame} of take {item.consumed.takeId} from shot{" "}
                  {item.source}.{" "}
                  {item.downstream
                    ? "Rebuilding the preceding continuation will change its source."
                    : `The edited source supplies frame ${item.proposed.frame}.`}
                </li>
              ))}
            </ul>
            <button
              type="button"
              disabled={busy}
              onClick={() => submit({ ...review.data, continuations: "keep" })}
            >
              Keep existing continuations
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                submit({ ...review.data, continuations: "regenerate" })
              }
            >
              Regenerate affected continuations
            </button>
            {editReview && (
              <button type="button" onClick={() => setReview(null)}>
                Cancel edit
              </button>
            )}
          </section>
        )}
        {latest?.status === "review" && (
          <p role="status">Retakes ready to compare</p>
        )}
      </div>
      <details className="export-settings">
        <summary>Export settings</summary>
        <fieldset disabled={busy} aria-label="Project export settings">
          {(["width", "height", "fps"] as const).map((key) => (
            <CheckField
              key={key}
              field={`export-${key}`}
              label={key === "fps" ? "Export frame rate" : `Export ${key}`}
            >
              <input
                type="number"
                min={key === "fps" ? 1 : 2}
                max={key === "fps" ? 120 : 4096}
                step={key === "fps" ? 1 : 2}
                value={output[key] || ""}
                required
                onChange={(e) =>
                  change({ ...output, [key]: Number(e.target.value) })
                }
              />
            </CheckField>
          ))}
        </fieldset>
      </details>
      {bar &&
        createPortal(
          <>
            <div className="generation-state" data-blocked={!!reason}>
              <span>Generation</span>
              <div role="status" aria-label="Workflow check">
                <span id="generation-readiness">{reason || workflow}</span>
              </div>
              {checkSummary}
            </div>
            <div className="generation-actions">
              <button
                type="button"
                disabled={disabled}
                className={dirty ? "primary" : undefined}
                onClick={save}
              >
                Save storyboard
              </button>
              <button
                type="button"
                id="board-check"
                disabled={disabled || !loaded || !check}
                onClick={() => check?.(output)}
              >
                Check storyboard
              </button>
              <button
                type="button"
                aria-describedby={reason ? "generation-readiness" : undefined}
                disabled={!!reason || disabled}
                className={reason ? undefined : "primary"}
                onClick={() =>
                  submit({ revision, settings: output }, onGenerationFailure)
                }
              >
                Generate film
              </button>
            </div>
          </>,
          bar,
        )}
      {latest && film.progress && (
        <FilmJob
          cut={latest}
          progress={film.progress}
          pending={pending}
          submit={(action) => submit({ action, cutId: latest.id })}
        />
      )}
      {latest?.status === "rendering" && !latest.pauseRequested && (
        <p role="status">
          Rendering film · storyboard revision {latest.board.revision}
        </p>
      )}
      {latest?.status === "assembling" && (
        <p role="status">
          Assembling film · storyboard revision {latest.board.revision}
        </p>
      )}
      {latest?.status === "failed" && (
        <p role="alert">Film failed · {latest.error}</p>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
