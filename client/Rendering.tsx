import { effectiveInputs, takePrompt } from "../shared/production.ts";
import { openingProfile } from "../shared/opening.ts";
import { PaneControls } from "./PaneControls.tsx";
import { shotTitle } from "./shotTitle.ts";
import { cutPreview } from "./cutPreview.ts";
import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  pendingPromotion,
  type FilmState,
  type ShotProgress,
} from "../shared/film.ts";
import type { Navigation } from "./Stages.tsx";
import { elapsed, labels, type JobSummary } from "./FilmJob.tsx";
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
  job: { active, phase },
  navigate,
  imageEndpoint,
  referenceName,
  renderFinal,
  visible,
  monitoring,
  viewPrompt,
}: {
  imageEndpoint: string;
  referenceName: (id: string) => string | undefined;
  film: FilmState;
  job: JobSummary;
  renderFinal: ReactNode;
  visible: boolean;
  monitoring: boolean;
  viewPrompt: (index: number) => void;
  navigate: Navigation["navigate"];
}) {
  const [selected, select] = useState<number>();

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
  const shot = cut.board.shots[active];
  const inputs =
    current && preview < 0 ? effectiveInputs(cut.board, shot) : undefined;
  const wholeFilm = cut.status === "ready" && selected === undefined;
  const remaining =
    phase === "rendering" && cut.startedAt
      ? estimate(progress, cut.startedAt, now)
      : undefined;
  const age =
    current &&
    now - (current.lastBackendUpdate ?? current.renderStartedAt ?? now);
  const quiet =
    current && now - (current.advancedAt ?? current.renderStartedAt ?? now);
  const heading = {
    idle: "",
    preparing: cut.firstCut?.stage,
    cancelling: "Cancelling film",
    pausing: "Preparing shots",
    paused: "Paused",
    cancelled: "Film cancelled",
    rendering: "Preparing shots",
    assembling: "Assembling film",
    ready: pendingPromotion(cut)
      ? "Checking final workflow"
      : cut.automatic?.cancelledAt
        ? "Automatic final cancelled"
        : cut.repair?.attention && !cut.automatic?.acceptedAt
          ? "Needs attention"
          : "Film complete",
    review: cut.repair?.attention
      ? "Needs attention"
      : cut.repair?.passed
        ? "Checks passed"
        : "Retakes ready",
    failed: "Job interrupted",
  }[phase];
  return (
    <section
      tabIndex={-1}
      id={monitoring ? "film-generation" : undefined}
      className="render-monitor"
      aria-label="Rendering monitor"
    >
      <PaneControls workspace="queue" />
      <div className="production-pane render-watch">
        <div className="render-line">
          <h2>
            {current ? (current.operation ?? "Waiting for generator") : heading}
          </h2>
          {current?.step && (
            <span>
              Step {current.step.value} of {current.step.max} ·{" "}
              {Math.round((100 * current.step.value) / current.step.max)}%
            </span>
          )}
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
            <button
              className="primary"
              type="button"
              onClick={() => navigate("Review & export")}
            >
              Review cut
            </button>
          )}
        </div>
        {current && (
          <div className="render-activity">
            {current.step && (
              <progress
                aria-label="Current operation"
                value={current.step.value}
                max={current.step.max}
              />
            )}
            <small>
              Last backend update ·{" "}
              {current.lastBackendUpdate
                ? `${Math.max(0, Math.floor(age / 1000))} s ago`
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
        <section
          className="render-screen"
          aria-label={wholeFilm ? "Full cut" : "Shot preview"}
        >
          {wholeFilm ? (
            <video
              controls
              preload="metadata"
              aria-label="Full cut player"
              src={`/api/films/${cut.id}/media`}
            >
              <track kind="captions" />
            </video>
          ) : preview >= 0 ? (
            <video
              key={cut.takeIds[preview]}
              controls
              onPlay={() => select(preview)}
              preload="auto"
              aria-label={`Rendered shot ${preview + 1}`}
              src={cutPreview(cut)(cut.takeIds[preview])}
            >
              <track kind="captions" />
            </video>
          ) : inputs ? (
            <div className="render-submission">
              <div className="render-line">
                <h3>Active prompt</h3>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={`View prompt for shot ${active + 1}`}
                  onClick={() => viewPrompt(active)}
                >
                  View prompt
                </button>
              </div>
              <h3>References</h3>
              <p>{takePrompt(shot, inputs)}</p>
              <div className="render-references">
                {inputs.references.map(({ role, imageId }, index) => {
                  const label = `${role} · ${referenceName(imageId) || "Reference unavailable"}`;
                  return (
                    <figure key={role + imageId}>
                      <img src={`${imageEndpoint}/${imageId}`} alt={label} />
                      <figcaption>
                        {role === "Opening image"
                          ? ""
                          : `Picture ${index + 1} · `}
                        {label}
                      </figcaption>
                    </figure>
                  );
                })}
                {shot.continuation ? (
                  <p>
                    Opening frame from shot{" "}
                    {cut.board.shots.findIndex(
                      (s) => s.id === shot.continuation?.shotId,
                    ) + 1}
                  </p>
                ) : (
                  !inputs.references.length && (
                    <p>
                      {inputs.profile === openingProfile.id
                        ? "Generated opening image"
                        : "No reference images"}
                    </p>
                  )
                )}
                {current.voices?.map((v) => (
                  <p key={v.memberId}>
                    Voice {v.voice} · {v.name} · {v.asset.name}
                  </p>
                ))}
              </div>
            </div>
          ) : (
            <span>No completed shots yet</span>
          )}
        </section>
        <div className="render-line">
          <span>
            {wholeFilm
              ? "Full cut"
              : preview >= 0
                ? `Preview · Shot ${preview + 1} of ${progress.length}`
                : "Preview available after the first shot"}
          </span>
          {wholeFilm && renderFinal && cut.target && (
            <span className="render-line">
              {cut.target.width} × {cut.target.height}
              {renderFinal}
            </span>
          )}
          {selected !== undefined && (
            <button type="button" onClick={() => select(undefined)}>
              {cut.status === "ready" ? "Show full cut" : "Follow latest"}
            </button>
          )}
        </div>
      </div>
      <div className="production-pane render-queue">
        <div className="render-line">
          <h2>Shot queue</h2>
          <small>
            {remaining
              ? `Estimated remaining · ${remaining}`
              : phase === "rendering"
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
                  aria-pressed={!wholeFilm && preview === i}
                  onClick={() => select(i)}
                >
                  <span className="render-line">
                    <strong>
                      {i + 1}. {shotTitle(shot)}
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
