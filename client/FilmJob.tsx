import { useRef } from "react";
import "./film-job.css";
import type { Cut, FilmState } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";

export const labels: Record<Take["status"], string> = {
  review: "Needs review",
  waiting: "Waiting for source",
  queued: "Queued",
  rendering: "Rendering",
  ready: "Completed",
  failed: "Failed",
  blocked: "Blocked",
  cancelled: "Cancelled",
};
export function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

export function FilmJob({
  primary,
  revision,
  dirty,
  cut,
  progress,
  uncertain,
  pending,
  submit,
  recheck,
}: {
  primary?: string;
  revision: number;
  dirty: boolean;
  cut: Cut;
  uncertain: number;
  progress: NonNullable<FilmState["progress"]>;
  pending: boolean;
  recheck: (takeId: string) => void;
  submit: (action: "pause" | "resume" | "cancel") => void;
}) {
  const active = progress.findIndex((take) => take.status === "rendering");
  const queued = progress.some(
    (take) => take.status === "queued" || take.status === "waiting",
  );
  const completed = progress.filter((take) => take.status === "ready").length;
  const lastUpdate = progress.reduce(
    (latest, take) => Math.max(latest, take.lastBackendUpdate ?? 0),
    0,
  );
  const running = cut.status === "rendering";
  const details = useRef<HTMLDialogElement>(null);
  const pausing = running && cut.pauseRequested && active >= 0;
  const phase = {
    cancelled: "Film cancelled",
    rendering: cut.cancelRequested
      ? "Cancelling after the active shot"
      : cut.pauseRequested
        ? pausing
          ? "Pausing after the active shot"
          : "Paused"
        : "Rendering film",
    assembling: "Assembling film",
    ready: "Film complete",
    review: "Retakes ready",
    failed: uncertain >= 0 ? "Needs review" : "Needs attention",
  }[cut.status];
  return (
    <section aria-label="Film job" className="film-job">
      <div className="job-phase">
        <div role="status">
          <strong data-failed={cut.status === "failed"}>{phase}</strong> ·
          storyboard revision {cut.board.revision}
        </div>
        <p>
          {cut.settings.width} × {cut.settings.height} · {cut.settings.fps} fps
          {revision !== cut.board.revision &&
            ` · Latest saved revision ${revision}`}
          {dirty && " · Unsaved edits excluded"}
        </p>
        {active >= 0 && (
          <div className="job-shot">
            Active shot {active + 1} · {cut.board.shots[active].prompt}
          </div>
        )}
      </div>
      <div className="job-count">
        <p>
          {completed} of {progress.length} shots completed
        </p>
        <progress
          aria-label="Shots completed"
          value={completed}
          max={progress.length}
        />
        <p>
          Elapsed ·{" "}
          {cut.startedAt
            ? elapsed((cut.finishedAt ?? Date.now()) - cut.startedAt)
            : "Unavailable"}
        </p>
      </div>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => details.current?.showModal()}
      >
        Job details
      </button>
      {running && queued && !pausing && (
        <button
          type="button"
          className={cut.pauseRequested && uncertain < 0 ? primary : undefined}
          disabled={pending}
          onClick={() => submit(cut.pauseRequested ? "resume" : "pause")}
        >
          {cut.pauseRequested ? "Resume film" : "Pause after active shot"}
        </button>
      )}
      {running && queued && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (
              window.confirm(
                "Cancel remaining shots? Any active shot will finish. All other queued shots in this film will be skipped. Completed takes and the previous cut will be kept. You cannot resume this run.",
              )
            )
              submit("cancel");
          }}
        >
          Cancel remaining shots
        </button>
      )}
      {uncertain >= 0 && (
        <button
          type="button"
          className={primary}
          disabled={pending}
          onClick={() => recheck(cut.takeIds[uncertain])}
        >
          Recheck shot {uncertain + 1}
        </button>
      )}
      {cut.status === "failed" && <p role="alert">Film failed · {cut.error}</p>}
      <dialog aria-label="Job details" ref={details}>
        <button type="button" onClick={() => details.current?.close()}>
          Close job details
        </button>
        <h3>Film job · revision {cut.board.revision}</h3>
        <p>
          Last backend update ·{" "}
          {lastUpdate > 0 && lastUpdate >= (cut.startedAt ?? 0) ? (
            <time dateTime={new Date(lastUpdate).toISOString()}>
              {new Date(lastUpdate).toLocaleString()}
            </time>
          ) : (
            "No response recorded"
          )}
        </p>
        <ol>
          {progress.map((take, index) => (
            <li key={cut.board.shots[index].id}>
              {cut.board.shots[index].prompt} · {labels[take.status]}
              {take.error && ` · ${take.error}`}
            </li>
          ))}
        </ol>
      </dialog>
    </section>
  );
}
