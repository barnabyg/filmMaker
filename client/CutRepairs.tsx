import "./repairs.css";
import { shotTitle } from "./shotTitle.ts";
import { visualChecks, type VisualReview } from "../shared/visual-review.ts";
import type { AudioReport } from "../shared/audio.ts";
import { useState } from "react";
import {
  availableFrames,
  cutTimeline,
  type FilmState,
  remainingRenders,
  remainingRetakes,
  type Cut,
} from "../shared/film.ts";
export function CutRepairs({
  current,
  candidates,
  picture,
  audio,
  latest,
  undo,
  disabled,
  start,
}: {
  current?: Cut;
  candidates?: FilmState["candidates"];
  picture?: VisualReview;
  audio?: AudioReport;
  latest?: Cut;
  undo: () => void;
  disabled: boolean;
  start: (limit: number) => void;
}) {
  const [limit, setLimit] = useState("6");
  const run = latest?.repair;
  const valid =
    !!limit && Number.isSafeInteger(Number(limit)) && Number(limit) >= 0;
  const spans = current && cutTimeline(current);
  return (
    <section
      className={run ? "repair-report" : "repair-plan"}
      aria-label="Cut repairs"
    >
      <h3>
        Cut repairs
        {!run && current && ` · ${current.pass ?? "final"} cut ${current.id}`}
      </h3>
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
                    Reserved · Shot {n} · {remainingRetakes(run, d.pass, n)}{" "}
                    {d.pass} retakes left
                  </div>
                ))}
              </li>
            ))}
          </ol>
        </>
      ) : (
        current &&
        spans && (
          <>
            <p>
              Affected shots unknown until checks run. Try existing footage
              first. Other takes must match the original inputs and timing.
            </p>
            <ol aria-label="Shots to check">
              {current.board.shots.map((shot, i) => {
                const takes = candidates?.[shot.id] ?? [];
                const selected = takes.find((t) => t.id === current.takeIds[i]);
                const assessment = picture?.assessments?.[i];
                const issue =
                  assessment &&
                  visualChecks([assessment]).find((c) => c.verdict === "fail");
                const problem = audio?.findings.find(
                  (f) => f.shot === i + 1 && f.kind === "problem",
                );
                const source = current.board.shots.findIndex(
                  (s) => s.id === shot.continuation?.shotId,
                );
                return (
                  <li key={shot.id}>
                    <strong>
                      Shot {i + 1} · {shotTitle(shot)}
                    </strong>
                    <div>
                      {selected ? (
                        <>
                          {takes.length} {takes.length === 1 ? "take" : "takes"}{" "}
                          ·{" "}
                          {Math.max(
                            0,
                            availableFrames(
                              selected.media,
                              current.settings.fps,
                            ) - spans[i].sourceEnd,
                          )}{" "}
                          spare frames after cut
                        </>
                      ) : (
                        "Footage unknown"
                      )}
                      {shot.locked && " · Locked"}
                      {source >= 0 && ` · Continues shot ${source + 1}`}
                      {shot.continuation?.takeId && " · Pinned"}
                    </div>
                    {issue && (
                      <small>Picture advisory · {issue.observation}</small>
                    )}
                    {problem && (
                      <small>Audio advisory · {problem.observed}</small>
                    )}
                  </li>
                );
              })}
            </ol>
            <p>
              Advisories cannot trigger renders. Only qualified checks can
              request retakes. Continuations count toward the limit.
            </p>
            <div role="status">
              {!valid ? (
                "Enter a nonnegative whole number."
              ) : Number(limit) === 0 ? (
                "Reuse only · No extra renders"
              ) : (
                <>
                  Extra renders unknown · Up to {Number(limit)} total ·{" "}
                  {current.pass === "draft"
                    ? "2 draft retakes"
                    : "1 final retake"}{" "}
                  per shot
                </>
              )}
            </div>
            <div className="repair-actions">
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
              <button
                type="button"
                disabled={disabled || !valid}
                onClick={() => start(Number(limit))}
              >
                Check and repair
              </button>
            </div>
          </>
        )
      )}
    </section>
  );
}
