import type { Cut, FilmState } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";

const labels: Record<Take["status"], string> = {
  review: "Needs review",
  waiting: "Waiting for source",
  queued: "Queued",
  rendering: "Rendering",
  ready: "Completed",
  failed: "Failed",
  blocked: "Blocked",
};
function elapsed(ms: number) {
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
  cut,
  progress,
  pending,
  submit,
}: {
  cut: Cut;
  progress: NonNullable<FilmState["progress"]>;
  pending: boolean;
  submit: (action: "pause" | "resume") => void;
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
  return (
    <section aria-label="Film job">
      <h3>Film job</h3>
      {active >= 0 && (
        <p>
          Active shot {active + 1} · {cut.board.shots[active].prompt}
        </p>
      )}
      <p>
        {completed} of {progress.length} shots completed
      </p>
      <p>
        Elapsed ·{" "}
        {cut.startedAt
          ? elapsed((cut.finishedAt ?? Date.now()) - cut.startedAt)
          : "Unavailable"}
      </p>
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
      {running && cut.pauseRequested && (
        <p role="status">
          {active >= 0 ? "Pausing after the active shot" : "Paused"}
        </p>
      )}
      {running && queued && (
        <button
          type="button"
          disabled={pending}
          onClick={() => submit(cut.pauseRequested ? "resume" : "pause")}
        >
          {cut.pauseRequested ? "Resume film" : "Pause after active shot"}
        </button>
      )}
      <ol>
        {progress.map((take, index) => (
          <li key={cut.board.shots[index].id}>
            {cut.board.shots[index].prompt} · {labels[take.status]}
            {take.error && ` · ${take.error}`}
          </li>
        ))}
      </ol>
    </section>
  );
}
