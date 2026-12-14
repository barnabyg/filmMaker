import { FilmFormat } from "./FilmFormat.tsx";
import { filmSize } from "../shared/production.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import type { FilmPreset } from "../shared/native.ts";
import "./review.css";
import { createPortal } from "react-dom";
import type { Navigation } from "./Stages.tsx";
import { CheckField } from "./CheckField.tsx";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  cutTimeline,
  invalidExportField,
  defaultExport,
  type FilmState,
  type ExportSettings,
} from "../shared/film.ts";
import { FilmJob } from "./FilmJob.tsx";
import { Rendering } from "./Rendering.tsx";
import { CutEditor, type ReorderCut } from "./CutEditor.tsx";
import { api } from "./api.ts";
export function FilmStudio({
  board,
  setPreset,
  navigation: { stage, setCut, navigate, jobStatus },
  projectId,
  projectName,
  check,
  returnToStoryboard,
  checkSummary,
  bar,
  disabled,
  workflow,
  onOutput,
  marked,
  mark,
  reorderCut,
  revision,
  dirty,
  generationBlocker,
  onGenerationStart,
  onGenerationFailure,
  saveMessage,
}: {
  board: Storyboard;
  setPreset: (preset: FilmPreset) => void;
  navigation: Navigation;
  projectId: string;
  projectName: string;
  onOutput: (settings: ExportSettings) => void;
  reorderCut: ReorderCut;
  marked: string[];
  mark: (id: string, checked: boolean) => void;
  bar: HTMLDivElement | null;
  disabled: boolean;
  workflow: string;
  returnToStoryboard: () => void;
  checkSummary?: ReactNode;
  check: ReactNode;
  revision: number;
  dirty: boolean;
  generationBlocker: string;
  onGenerationStart: () => void;
  onGenerationFailure: (error: unknown) => Promise<void>;
  saveMessage: string;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const endpoint = `/api/projects/${projectId}/films`;
  const [film, setFilm] = useState<FilmState>({});
  const [rate, change] = useState<number>();
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [editReview, setReview] = useState<{
    data: Record<string, unknown>;
    affected: NonNullable<FilmState["affected"]>;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    // Ignore any poll started before a pause, resume or other job change.
    if (pending) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const state = await api<FilmState>(endpoint);
        if (active) {
          setFilm(state);
          setLoaded(true);
          setPollError("");
        }
      } catch (e) {
        if (active) setPollError(String(e));
      } finally {
        if (active) timer = setTimeout(refresh, 800);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [endpoint, pending]);
  const { current, latest } = film;
  const { unresolved } = film;
  const retryable = latest?.status === "failed" && !unresolved;
  const jobAction =
    retryable ||
    unresolved ||
    (latest?.status === "rendering" && latest.pauseRequested);
  useEffect(
    () =>
      setCut((previous) => (previous?.id === current?.id ? previous : current)),
    [current, setCut],
  );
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
  const previous = latest?.settings ?? defaultExport;
  const output = {
    ...(board.filmPreset ? filmSize(board, board.filmPreset) : previous),
    fps: rate ?? previous.fps,
  };
  const { width, height, fps } = output;
  useEffect(
    () => onOutput({ width, height, fps }),
    [onOutput, width, height, fps],
  );
  const monitoring =
    latest?.status === "rendering" || latest?.status === "assembling";
  const busy = pending || monitoring;
  const blocker = !loaded
    ? pollError || "Loading film export."
    : busy
      ? "Wait for the current film job to finish."
      : unresolved
        ? "Resolve the unconfirmed submission before rendering again."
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
      if (data.action === "recheck") {
        await api(`/api/projects/${projectId}/takes`, data);
        setFilm(await api<FilmState>(endpoint));
        return;
      }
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
  const primary = stage === "Brief" ? undefined : "primary";
  const reviewing = stage === "Review & export";
  const [formatOpen, setFormatOpen] = useState(false);
  const outputLabel = `${width} × ${height} · ${fps || "—"} fps`;
  const durationLabel = invalidExportField(output)
    ? "—"
    : `${Number(((cutTimeline({ board, settings: output }).at(-1)?.endFrame ?? 0) / fps).toFixed(3))} s`;
  const settings = (
    <details
      className="export-settings"
      open={formatOpen}
      onToggle={(event) => setFormatOpen(event.currentTarget.open)}
    >
      <summary data-output={stage === "Generate" ? undefined : outputLabel}>
        Film format
      </summary>
      <fieldset disabled={busy || disabled} aria-label="Film format settings">
        <FilmFormat board={board} setPreset={setPreset} />
        <CheckField field="export-fps" label="Film frame rate">
          <input
            type="number"
            min={1}
            max={120}
            step={1}
            value={fps || ""}
            required
            onChange={(e) => change(Number(e.target.value))}
          />
        </CheckField>
      </fieldset>
    </details>
  );
  const impacts = review && current?.id === review.data.cutId && (
    <section
      className="production-pane impacts"
      aria-label="Affected continuations"
    >
      <h3>Affected continuations</h3>
      <ul>
        {review.affected.map((item) => (
          <li key={item.shot}>
            Shot {item.shot} · {item.title} used frame {item.consumed.frame} of
            take {item.consumed.takeId} from shot {item.source}.{" "}
            {item.downstream
              ? "Rebuilding the preceding continuation will change its source."
              : `The edited source supplies frame ${item.proposed.frame}.`}
          </li>
        ))}
      </ul>
      <div className="impact-actions">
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
      </div>
    </section>
  );
  return (
    <section aria-label="Film export">
      {jobStatus && createPortal(filmStatus(film), jobStatus)}
      <Rendering
        key={latest?.id}
        visible={stage === "Generate"}
        monitoring={monitoring}
        film={film}
        navigate={navigate}
      />
      {stage === "Generate" && !monitoring && (
        <section
          id="film-generation"
          tabIndex={-1}
          aria-label="Film generation"
          className="production-pane render-empty"
        >
          <h2>Generate film</h2>
          <section className="film-summary" aria-label="Film summary">
            <strong>{projectName}</strong>
            <p>
              {dirty && <strong>Unsaved draft · </strong>}
              {revision ? `Saved revision ${revision}` : "No saved revision"}
            </p>
            <p>
              {board.shots.length} {board.shots.length === 1 ? "shot" : "shots"}{" "}
              · {durationLabel}
            </p>
            <p aria-live="polite">{outputLabel}</p>
          </section>
          {settings}
          <div className="generation-state" data-blocked={!!reason}>
            <div role="status" aria-label="Workflow check">
              <span id="generation-readiness">{reason || workflow}</span>
            </div>
            {checkSummary}
          </div>
          <div className="generation-actions">
            <button type="button" onClick={returnToStoryboard}>
              Go to storyboard
            </button>
            {check}
            <button
              type="button"
              aria-describedby={reason ? "generation-readiness" : undefined}
              disabled={!!reason || disabled}
              className={reason || jobAction ? undefined : primary}
              onClick={() => {
                onGenerationStart();
                void submit(
                  { revision, settings: output },
                  onGenerationFailure,
                );
              }}
            >
              Generate film
            </button>
          </div>
        </section>
      )}
      <div
        hidden={stage === "Generate"}
        className={reviewing ? "review-grid" : undefined}
      >
        <div className={reviewing ? "production-pane current-cut" : undefined}>
          <div hidden={!reviewing}>
            {loaded && !current && (
              <div className="preview-message">
                <strong>No cut yet</strong>
                <p>
                  Save your storyboard and generate a film to compare takes,
                  trim shots and download your MP4.
                </p>
                <button type="button" onClick={returnToStoryboard}>
                  Go to storyboard
                </button>
              </div>
            )}
            {current && (
              <>
                <h2>Current cut</h2>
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
                <p className="readout">
                  Cut {current.id} · storyboard revision{" "}
                  {current.board.revision} · {current.settings.width} ×{" "}
                  {current.settings.height} · {current.settings.fps} fps
                </p>
                <a
                  className="download-film"
                  href={`/api/films/${current.id}/media`}
                  download={`cut-${current.id}.mp4`}
                >
                  Download film
                </a>
              </>
            )}
            {latest?.status === "review" && (
              <p role="status">Retakes ready to compare</p>
            )}
          </div>
          {!reviewing && impacts && (
            <button
              className="impact-link"
              type="button"
              onClick={() => navigate("Review & export")}
            >
              Review affected continuations
            </button>
          )}
          {stage !== "Generate" && settings}
        </div>
        <div hidden={!reviewing || !current} className="review-details">
          {current && (
            <CutEditor
              key={current.id}
              impacts={impacts}
              reviewing={reviewing}
              cut={current}
              marked={marked.filter((id) =>
                current.board.shots.some((s) => s.id === id),
              )}
              reorderCut={reorderCut}
              mark={mark}
              playhead={() => player.current?.currentTime ?? 0}
              candidates={film.candidates}
              busy={busy || !!unresolved || review?.data.cutId === current.id}
              submit={(data) => submit({ ...data, cutId: current.id })}
            />
          )}
        </div>
      </div>
      {bar &&
        createPortal(
          <>
            {stage === "Generate" && latest && film.progress && (
              <FilmJob
                primary={primary}
                revision={revision}
                dirty={dirty}
                cut={latest}
                retry={
                  retryable
                    ? () => {
                        onGenerationStart();
                        void submit(
                          {
                            action: "retry",
                            cutId: latest.id,
                            revision,
                            settings: output,
                          },
                          onGenerationFailure,
                        );
                      }
                    : undefined
                }
                retryDisabled={!!reason || disabled}
                unresolved={unresolved}
                progress={film.progress}
                pending={pending}
                submit={(action) => submit({ action, cutId: latest.id })}
                recheck={(takeId) => submit({ action: "recheck", takeId })}
              />
            )}
            {pollError && <p role="alert">{pollError}</p>}
            {error && <p role="alert">{error}</p>}
          </>,
          bar,
        )}
    </section>
  );
}

function filmStatus({ latest, progress = [], unresolved }: FilmState) {
  if (latest?.cancelRequested) return "Cancelling";
  if (latest?.status === "assembling") return "Assembling";
  if (unresolved || latest?.status === "failed") return "Needs attention";
  if (latest?.status !== "rendering") return "";
  if (
    progress.some((take) =>
      ["failed", "review", "blocked"].includes(take.status),
    )
  )
    return "Needs attention";
  const active = progress.findIndex((take) => take.status === "rendering");
  if (latest.pauseRequested) return active >= 0 ? "Pausing" : "Paused";
  return active >= 0
    ? `Rendering ${active + 1} of ${progress.length}`
    : "Queued";
}
