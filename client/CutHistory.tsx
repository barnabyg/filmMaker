import { useState } from "react";
import type { CutSummary } from "../shared/film.ts";
import { api } from "./api.ts";
import { DeliveryResult } from "./DeliveryResult.tsx";

export function CutHistory({
  endpoint,
  currentId,
}: {
  endpoint: string;
  currentId: number;
}) {
  const [cuts, setCuts] = useState<CutSummary[]>();
  const [error, setError] = useState("");
  const [selection, select] = useState<number>();
  const earlier = cuts?.find((c) => c.id === selection);
  return (
    <details
      onToggle={async (event) => {
        if (!event.currentTarget.open) {
          select(undefined);
          return;
        }
        setError("");
        try {
          const history = await api<CutSummary[]>(`${endpoint}?history`);
          setCuts(history.filter((c) => c.id < currentId));
        } catch (e) {
          setError(String(e));
        }
      }}
    >
      <summary>Earlier cuts</summary>
      {error ? (
        <p role="alert">{error}</p>
      ) : !cuts ? (
        <p>Loading cuts…</p>
      ) : !cuts.length ? (
        <p>No earlier cuts.</p>
      ) : (
        <label>
          Compare with
          <select
            value={selection ?? ""}
            onChange={(e) => select(Number(e.target.value))}
          >
            <option value="">Choose an earlier cut</option>
            {cuts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.pass === "draft" ? "Draft" : "Final"} cut {c.id} · Revision{" "}
                {c.revision}
              </option>
            ))}
          </select>
        </label>
      )}
      {earlier && (
        <>
          <video
            aria-label="Earlier cut player"
            src={`/api/films/${earlier.id}/media`}
            controls
            preload="metadata"
          >
            <track kind="captions" />
          </video>
          <DeliveryResult cut={earlier} />
          <p>
            {earlier.settings.width} × {earlier.settings.height} ·{" "}
            {earlier.settings.fps} fps · Comparison only. Edits still apply to
            cut {currentId}.
          </p>
          <a
            href={`/api/films/${earlier.id}/media`}
            download={`cut-${earlier.id}.mp4`}
          >
            Download cut {earlier.id}
          </a>
        </>
      )}
    </details>
  );
}
