import { useState } from "react";
import {
  remainingRenders,
  remainingRetakes,
  type Cut,
} from "../shared/film.ts";
export function CutRepairs({
  latest,
  undo,
  disabled,
  start,
}: {
  latest?: Cut;
  undo: () => void;
  disabled: boolean;
  start: (limit: number) => void;
}) {
  const [limit, setLimit] = useState("6");
  const run = latest?.repair;
  return (
    <section aria-label="Cut repairs">
      <h3>Cut repairs</h3>
      {run ? (
        <>
          <p role="status">
            {latest?.status === "cancelled"
              ? "Repairs cancelled"
              : latest?.automatic?.acceptedAt
                ? `Accepted after manual review · ${run.attention}`
                : run.attention
                  ? `Needs attention · ${run.attention}`
                  : (run.passed ?? "Checking picture, sound and joins…")}
          </p>
          <p>
            {remainingRenders(run)} of {run.ceiling} renders left
          </p>
          {run.intervals && (
            <details>
              <summary>Interval evidence</summary>
              {[run.intervals.first, run.intervals.revised].map(
                (pass, i) =>
                  pass && (
                    <p key={pass.cutId}>
                      {i ? "Revised" : "First pass"} · cut {pass.cutId} ·{" "}
                      {pass.frames} frames · picture {pass.picture} ·{" "}
                      {pass.problems.join(" ") || "No issues recorded"}
                    </p>
                  ),
              )}
              {run.intervals.sources.map((s) => (
                <p key={`${s.shot}-${s.takeId}`}>
                  Shot {s.shot} · {s.takeId} · {s.scan.frames} frames at{" "}
                  {s.scan.fps} fps
                  <br />
                  {s.planned && (
                    <>
                      Planned {s.planned.start}–{s.planned.end} s ·{" "}
                    </>
                  )}
                  Observed{" "}
                  {s.best?.events
                    .map((e) => `${e.action} at frames ${e.start}–${e.end - 1}`)
                    .join(", ") ?? "unresolved"}{" "}
                  · {s.problem}
                  {s.audio.map((f) => (
                    <span key={f.check + f.start}>
                      {" "}
                      {f.check} · {f.observed}
                    </span>
                  ))}
                </p>
              ))}
            </details>
          )}
          {run.intervals?.revised &&
            run.passed &&
            latest?.status === "ready" && (
              <button type="button" disabled={disabled} onClick={undo}>
                Undo interval repair
              </button>
            )}
          <ol>
            {run.decisions.map((d) => (
              <li key={`${d.pass}-${d.selection}`}>
                {d.pass} · Shot {d.shot} · {d.reason} · {d.change} ·{" "}
                {d.renders.length}{" "}
                {d.renders.length === 1 ? "render" : "renders"}
                {d.renders.map((n) => (
                  <div key={n}>
                    Shot {n} · {remainingRetakes(run, d.pass, n)} {d.pass}{" "}
                    retakes left
                  </div>
                ))}
              </li>
            ))}
          </ol>
        </>
      ) : (
        <>
          <label>
            Extra video render limit
            <input
              type="number"
              value={limit}
              min={0}
              step={1}
              onChange={(e) => setLimit(e.target.value)}
            />
          </label>
          <p>
            Try existing footage first. Only qualified checks can schedule
            retakes. Each shot gets up to two draft retakes and one final
            retake. Continuations count toward the limit.
          </p>
          <button
            type="button"
            disabled={
              disabled ||
              !limit ||
              !Number.isSafeInteger(Number(limit)) ||
              Number(limit) < 0
            }
            onClick={() => start(Number(limit))}
          >
            Check and repair
          </button>
        </>
      )}
    </section>
  );
}
