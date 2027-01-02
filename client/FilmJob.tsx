import { effectiveInputs, takePrompt } from "../shared/production.ts";
import { shotTitle } from "./shotTitle.ts";
import { DeliveryResult } from "./DeliveryResult.tsx";
import { type Ref, useImperativeHandle, useRef } from "react";
import "./film-job.css";
import {
  pendingPromotion,
  requiresNativeMedia,
  remainingRenders,
  type Cut,
  type FilmState,
} from "../shared/film.ts";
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

export function describeJob({
  latest: cut,
  progress = [],
  unresolved,
}: FilmState) {
  const active = progress.findIndex((take) => take.status === "rendering");
  const completed = progress.filter((take) => take.status === "ready").length;
  const phase = cut?.cancelRequested
    ? "cancelling"
    : cut?.status === "preparing" && cut.pauseRequested
      ? cut.firstCut?.paused
        ? "paused"
        : "pausing"
      : cut?.status === "rendering" && cut.pauseRequested
        ? active >= 0
          ? "pausing"
          : "paused"
        : (cut?.status ?? "idle");
  const interrupted =
    cut?.status === "rendering" &&
    progress.some((take) =>
      ["failed", "review", "blocked"].includes(take.status),
    );
  const status = {
    idle: "",
    preparing: cut?.firstCut?.stage ?? "Preparing draft",
    cancelling: "Cancelling",
    pausing: "Pausing",
    paused: "Paused",
    cancelled: "",
    rendering:
      active >= 0 ? `Rendering ${active + 1} of ${progress.length}` : "Queued",
    assembling: "Assembling",
    ready: pendingPromotion(cut)
      ? "Checking final workflow"
      : cut?.repair?.attention &&
          !cut.automatic?.acceptedAt &&
          !cut.automatic?.cancelledAt
        ? "Needs attention"
        : "",
    review: cut?.repair?.attention ? "Needs attention" : "",
    failed: "Needs attention",
  }[phase];
  const navigation =
    phase !== "cancelling" &&
    phase !== "assembling" &&
    (unresolved || interrupted)
      ? "Needs attention"
      : status;
  return { active, completed, phase, navigation } as const;
}
export type JobSummary = ReturnType<typeof describeJob>;
function memory(bytes?: number) {
  if (bytes === undefined) return "Unavailable";
  return bytes < 1024 ** 2
    ? `${Math.round(bytes / 1024)} KiB`
    : `${Math.round(bytes / 1024 ** 2)} MiB`;
}
export function FilmJob({
  job: { active, completed, phase },
  viewPrompt,
  primary,
  revision,
  dirty,
  cut,
  approvedDraft,
  progress,
  unresolved,
  pending,
  submit,
  recheck,
  retry,
  retryDisabled,
}: {
  job: JobSummary;
  viewPrompt: Ref<(index: number) => void>;
  primary?: string;
  revision: number;
  dirty: boolean;
  cut: Cut;
  approvedDraft?: Cut;
  unresolved: FilmState["unresolved"];
  progress: NonNullable<FilmState["progress"]>;
  pending: boolean;
  retry?: () => void;
  retryDisabled: boolean;
  recheck: (takeId: string) => void;
  submit: (action: "pause" | "resume" | "cancel" | "recheck-reference") => void;
}) {
  const queued = progress.some(
    (take) => take.status === "queued" || take.status === "waiting",
  );

  const lastUpdate = progress.reduce(
    (latest, take) => Math.max(latest, take.lastBackendUpdate ?? 0),
    0,
  );
  const running = cut.status === "rendering";
  const automatic = cut.automatic;
  const start =
    automatic?.draft?.finishedAt ?? automatic?.startedAt ?? cut.startedAt;
  const preparing = cut.status === "preparing";
  const detailsButton = useRef<HTMLButtonElement>(null);
  const details = useRef<HTMLDialogElement>(null);
  useImperativeHandle(viewPrompt, () => (index) => {
    const dialog = details.current;
    if (!dialog) return;
    const prompt = dialog.querySelectorAll("details")[index];
    prompt.open = true;
    dialog.showModal();
    prompt.querySelector("summary")?.focus();
  });
  const heading = {
    idle: "",
    preparing: cut.firstCut?.stage ?? "Preparing draft",
    cancelling: preparing
      ? "Cancelling after the active task"
      : "Cancelling after the active shot",
    pausing: preparing
      ? "Pausing after the active task"
      : "Pausing after the active shot",
    paused: "Paused",
    cancelled: "Film cancelled",
    rendering: "Rendering film",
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
    failed: unresolved ? "Needs review" : "Needs attention",
  }[phase];
  return (
    <section aria-label="Film job" className="film-job">
      <div className="job-phase">
        <div role="status">
          <strong data-failed={cut.status === "failed"}>
            {cut.delivery?.direct
              ? "Direct final · "
              : cut.pass === "draft"
                ? "Draft · "
                : cut.approvedDraftId
                  ? "Final · "
                  : ""}
            {cut.reviewDraft && phase === "ready"
              ? "Ready for review"
              : heading}
          </strong>{" "}
          · storyboard revision {cut.board.revision}
        </div>
        <p>
          {cut.settings.width} × {cut.settings.height} · {cut.settings.fps} fps
          {revision !== cut.board.revision &&
            ` · Latest saved revision ${revision}`}
          {dirty && " · Unsaved edits excluded"}
        </p>
        {active >= 0 && (
          <div className="job-shot">
            Active shot {active + 1} · {shotTitle(cut.board.shots[active])}
          </div>
        )}
        <DeliveryResult cut={cut} />
      </div>
      <div className="job-count">
        {cut.firstCut?.references && (
          <p>
            {cut.firstCut.references.completed} of{" "}
            {cut.firstCut.references.total} references ready
            {cut.firstCut.reference && ` · ${cut.firstCut.reference.subject}`}
          </p>
        )}
        {progress.length > 0 && (
          <>
            <p>
              {completed} of {progress.length} shots completed ·{" "}
              <strong>
                {Math.floor((100 * completed) / progress.length)}%
              </strong>
            </p>
            <progress
              aria-label="Shots completed"
              value={completed}
              max={progress.length}
            />
          </>
        )}
        <p>
          Elapsed ·{" "}
          {start
            ? elapsed((cut.finishedAt ?? Date.now()) - start)
            : "Unavailable"}
        </p>
        {requiresNativeMedia(cut) && (
          <p>
            Peak VRAM · {memory(automatic?.peakVram ?? cut.peakVram)}
            {automatic && cut.repair && (
              <>
                {" "}
                · {remainingRenders(cut.repair)} of {cut.repair.ceiling} renders
                left
              </>
            )}
          </p>
        )}
      </div>
      <button
        type="button"
        ref={detailsButton}
        aria-haspopup="dialog"
        onClick={() => details.current?.showModal()}
      >
        Job details
      </button>
      {(preparing || (running && queued)) &&
        phase !== "pausing" &&
        !cut.cancelRequested && (
          <button
            type="button"
            className={cut.pauseRequested && !unresolved ? primary : undefined}
            disabled={pending}
            onClick={() => submit(cut.pauseRequested ? "resume" : "pause")}
          >
            {cut.pauseRequested
              ? "Resume film"
              : preparing
                ? "Pause after active task"
                : "Pause after active shot"}
          </button>
        )}
      {pendingPromotion(cut) && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (
              window.confirm(
                "Cancel final rendering and keep the checked draft?",
              )
            )
              submit("cancel");
          }}
        >
          Cancel automatic final
        </button>
      )}
      {(preparing || (running && (queued || cut.automatic))) &&
        !cut.cancelRequested && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (
                window.confirm(
                  preparing
                    ? "Cancel preparation? The active task will finish. Completed references will be kept. You cannot resume this run."
                    : "Cancel remaining shots? Any active shot will finish. All other queued shots in this film will be skipped. Completed takes and the previous cut will be kept. You cannot resume this run.",
                )
              )
                submit("cancel");
            }}
          >
            {preparing ? "Cancel preparation" : "Cancel remaining shots"}
          </button>
        )}
      {unresolved && (
        <p role="alert">
          Shot {unresolved.shot} submission unconfirmed · revision{" "}
          {unresolved.revision}. Restore the generator and recheck the existing
          job without submitting again.
        </p>
      )}
      {unresolved && (
        <button
          type="button"
          className={primary}
          disabled={pending || unresolved.checking || !!cut.cancelRequested}
          onClick={() => recheck(unresolved.takeId)}
        >
          Recheck shot {unresolved.shot}
        </button>
      )}
      {cut.status === "cancelled" && cut.firstCut?.reference && (
        <p role="alert">
          Recheck {cut.firstCut.reference.subject} to collect the active image.
          The film will stay cancelled. {cut.error}
        </p>
      )}
      {!preparing && cut.firstCut?.reference && (
        <button
          type="button"
          className={primary}
          disabled={pending}
          onClick={() => submit("recheck-reference")}
        >
          Recheck reference
        </button>
      )}
      {retry && (
        <button
          type="button"
          className={primary}
          disabled={retryDisabled}
          onClick={retry}
        >
          {cut.pass === "draft"
            ? "Retry draft"
            : cut.approvedDraftId
              ? "Retry final"
              : "Retry film"}
        </button>
      )}
      {retry && (
        <p>
          {cut.approvedDraftId
            ? "Retry the approved draft and reuse completed final takes."
            : progress.some((t) => t.voices?.length)
              ? "Retry this job with its original voice references. Use Preview corrections to apply saved changes."
              : "Retry the saved storyboard and reuse compatible completed takes."}
        </p>
      )}
      {cut.firstCut?.paused && cut.error && (
        <p role="alert">
          {cut.error} Resume to check the saved references again, or cancel
          preparation to revise the brief.
        </p>
      )}
      {cut.status === "failed" && !unresolved && (
        <p role="alert">
          {cut.firstCut && !progress.length
            ? cut.firstCut.stage
            : "Film failed"}{" "}
          · {cut.error}
        </p>
      )}
      <dialog
        aria-label="Job details"
        ref={details}
        onClose={() => {
          // The first take may have replaced the View prompt button.
          if (completed > 0 || active < 0) detailsButton.current?.focus();
        }}
      >
        <button type="button" onClick={() => details.current?.close()}>
          Close job details
        </button>
        <h3>Film job · revision {cut.board.revision}</h3>
        {!automatic && requiresNativeMedia(cut) && (
          <>
            <p>Peak VRAM sampled on device during rendering</p>
            {approvedDraft && (
              <p>
                Draft ·{" "}
                {approvedDraft.startedAt && approvedDraft.finishedAt
                  ? elapsed(approvedDraft.finishedAt - approvedDraft.startedAt)
                  : "Unavailable"}{" "}
                · Peak VRAM{" "}
                {memory(
                  approvedDraft.automatic?.peakVram ?? approvedDraft.peakVram,
                )}
              </p>
            )}
          </>
        )}
        {automatic && cut.repair && (
          <>
            <p>
              Total elapsed ·{" "}
              {elapsed((cut.finishedAt ?? Date.now()) - automatic.startedAt)} ·
              Peak VRAM sampled on device during rendering
            </p>
            {automatic.draft && (
              <p>
                Draft ·{" "}
                {elapsed(automatic.draft.finishedAt - automatic.startedAt)} ·
                Peak VRAM {memory(automatic.draft.peakVram)} ·{" "}
                {automatic.draft.verdict}
              </p>
            )}
            <p>{cut.repair.attention ?? cut.repair.passed}</p>
            {cut.repair.decisions.map((d) => (
              <p key={d.selection}>
                {d.pass} · Shot {d.shot} · {d.reason} · {d.change}
              </p>
            ))}
          </>
        )}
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
              {shotTitle(cut.board.shots[index])} · {labels[take.status]}
              {take.error && ` · ${take.error}`}
              <details>
                <summary>Prompt for shot {index + 1}</summary>
                <p>
                  {takePrompt(
                    cut.board.shots[index],
                    effectiveInputs(cut.board, cut.board.shots[index]),
                  )}
                </p>
              </details>
            </li>
          ))}
        </ol>
      </dialog>
    </section>
  );
}
