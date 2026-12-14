import { useEffect, useRef, useState } from "react";
import type { FilmState, ShotProgress } from "../shared/film.ts";
import type { Navigation } from "./Stages.tsx";
import { elapsed, labels } from "./FilmJob.tsx";
import "./rendering.css";

function duration(p: ShotProgress, now: number) {
  if (!p.renderStartedAt) return;
  const end =
    p.renderFinishedAt ?? (p.status === "rendering" ? now : undefined);
  if (end) return Math.max(0, end - p.renderStartedAt);
}

// Reused takes from a previous cut are complete but are not timing samples for this run.
function estimate(progress: ShotProgress[], start: number, now: number) {
  const samples = progress.filter(
    (p) =>
      p.status === "ready" &&
      p.renderStartedAt &&
      p.renderStartedAt >= start &&
      p.renderFinishedAt,
  );
  if (
    !samples.length ||
    progress.some((p) => ["review", "failed", "blocked"].includes(p.status))
  )
    return;
  const mean =
    samples.reduce((sum, p) => sum + (duration(p, now) ?? 0), 0) /
    samples.length;
  const left = progress.reduce(
    (sum, p) =>
      sum +
      (p.status === "ready" ? 0 : Math.max(0, mean - (duration(p, now) ?? 0))),
    0,
  );
  if (left > 0) return elapsed(Math.ceil(left / 1000) * 1000);
}

export function Rendering({
  film: { latest: cut, progress },
  navigate,
  visible,
  monitoring,
}: {
  film: FilmState;
  visible: boolean;
  monitoring: boolean;
  navigate: Navigation["navigate"];
}) {
  const [selected, select] = useState<number>();
  const active = progress?.findIndex((p) => p.status === "rendering") ?? -1;
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (visible && active >= 0 && row.current) {
      const list = row.current.parentElement;
      if (list && list.scrollHeight > list.clientHeight)
        list.scrollTop +=
          row.current.getBoundingClientRect().top -
          list.getBoundingClientRect().top -
          8;
    }
  }, [active, visible]);
  if (!visible || !cut || !progress?.length) return null;
  const now = Date.now();
  const completed = progress.filter((p) => p.status === "ready").length;
  const current = progress[active];
  const preview =
    selected ??
    progress.reduce((latest, p, i) => {
      if (p.status !== "ready") return latest;
      return (p.renderFinishedAt ?? 0) >=
        (progress[latest]?.renderFinishedAt ?? 0)
        ? i
        : latest;
    }, -1);
  const remaining =
    cut.status === "rendering" &&
    !cut.pauseRequested &&
    !cut.cancelRequested &&
    cut.startedAt
      ? estimate(progress, cut.startedAt, now)
      : undefined;
  const age =
    current &&
    now - (current.lastBackendUpdate ?? current.renderStartedAt ?? now);
  const quiet =
    current && now - (current.advancedAt ?? current.renderStartedAt ?? now);
  const scene = cut.board.shots[active]?.scene;
  return (
    <section
      tabIndex={-1}
      id={monitoring ? "film-generation" : undefined}
      className="render-monitor"
      aria-label="Rendering monitor"
    >
      <div className="production-pane render-watch">
        <div className="render-line">
          <h2>
            {cut.status === "cancelled"
              ? "Film cancelled"
              : cut.cancelRequested
                ? "Cancelling film"
                : current
                  ? `Rendering shot ${active + 1}${scene ? ` · ${scene}` : ""}`
                  : cut.status === "assembling"
                    ? "Assembling film"
                    : cut.status === "rendering"
                      ? cut.pauseRequested
                        ? "Paused"
                        : "Preparing shots"
                      : cut.status === "failed"
                        ? "Job interrupted"
                        : cut.status === "review"
                          ? "Retakes ready"
                          : "Film complete"}
          </h2>
          {!monitoring && (
            <button
              type="button"
              onClick={() =>
                document.getElementById("film-generation")?.focus()
              }
            >
              Prepare another run
            </button>
          )}
          {(cut.status === "ready" || cut.status === "review") && (
            <button type="button" onClick={() => navigate("Review & export")}>
              Review cut
            </button>
          )}
        </div>
        {current && (
          <div className="render-activity">
            <div className="render-line">
              <strong>{current.operation ?? "Waiting for generator"}</strong>
              {current.step && (
                <span>
                  Step {current.step.value} of {current.step.max} ·{" "}
                  {Math.round((100 * current.step.value) / current.step.max)}%
                </span>
              )}
            </div>
            {current.step && (
              <progress
                aria-label="Current operation"
                value={current.step.value}
                max={current.step.max}
              />
            )}
            <small>
              {current.lastBackendUpdate
                ? `Generator response ${Math.max(0, Math.floor(age / 1000))} s ago`
                : "Awaiting first response"}
            </small>
            {age >= 60000 ? (
              <p role="alert">
                No generator response for over a minute. Check ComfyUI before
                retrying.
              </p>
            ) : (
              quiet >= 300000 && (
                <p role="alert">
                  No operation updates for five minutes. This shot may be
                  stalled or the generator may not report steps.
                </p>
              )
            )}
          </div>
        )}
        <div className="render-screen">
          {preview >= 0 ? (
            <video
              key={cut.takeIds[preview]}
              controls
              onPlay={() => select(preview)}
              preload="auto"
              aria-label={`Rendered shot ${preview + 1}`}
              src={`/api/takes/${cut.takeIds[preview]}/media`}
            >
              <track kind="captions" />
            </video>
          ) : (
            <span>
              {current
                ? cut.board.shots[active].prompt
                : "No completed shots yet"}
            </span>
          )}
        </div>
        <div className="render-line">
          <span>
            {preview >= 0
              ? `Preview · Shot ${preview + 1}`
              : "Preview available after the first shot"}
          </span>
          {selected !== undefined && (
            <button type="button" onClick={() => select(undefined)}>
              Follow latest
            </button>
          )}
        </div>
      </div>
      <div className="production-pane render-queue">
        <div className="render-line">
          <h2>Shot queue</h2>
          <strong>{Math.floor((100 * completed) / progress.length)}%</strong>
        </div>
        <div className="segments" aria-hidden="true">
          {progress.map((p, i) => (
            <i key={cut.takeIds[i]} data-state={p.status} />
          ))}
        </div>
        <div className="render-line">
          <span>
            {completed} / {progress.length} shots complete
          </span>
          <small>
            {remaining
              ? `Estimated remaining · ${remaining}`
              : cut.status === "rendering" &&
                  !cut.pauseRequested &&
                  !cut.cancelRequested
                ? "Estimating render time…"
                : ""}
          </small>
        </div>
        <ol>
          {progress.map((p, i) => {
            const shot = cut.board.shots[i];
            const ms = duration(p, now);
            return (
              <li key={shot.id} ref={active === i ? row : undefined}>
                <button
                  type="button"
                  disabled={p.status !== "ready"}
                  data-state={p.status}
                  aria-pressed={preview === i}
                  onClick={() => select(i)}
                >
                  <span className="render-line">
                    <strong>
                      {i + 1}. {shot.scene && `${shot.scene} · `}
                      {shot.action || shot.prompt}
                    </strong>
                    {ms !== undefined && <time>{elapsed(ms)}</time>}
                  </span>
                  <span className="queue-status">{labels[p.status]}</span>
                  {p.error && <span>{p.error}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
