import { useState } from "react";
import {
  remainingRenders,
  remainingRetakes,
  type Cut,
} from "../shared/film.ts";
export function CutRepairs({
  latest,
  disabled,
  start,
}: {
  latest?: Cut;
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
