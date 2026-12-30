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
  const [removing, setRemoving] = useState(false);
  const [notice, setNotice] = useState("");
  const earlier = cuts?.find((c) => c.id === selection);
  async function remove(cut: CutSummary) {
    if (
      !window.confirm(
        `Remove cut ${cut.id} (storyboard revision ${cut.revision}) and permanently delete its project MP4? Your storyboard, takes, images and downloaded copies will stay.`,
      )
    )
      return;
    setRemoving(true);
    setNotice("");
    try {
      const { mediaDeleted } = await api<{ mediaDeleted: boolean }>(endpoint, {
        action: "remove-cut",
        cutId: cut.id,
      });
      select(undefined);
      setCuts((items) => items?.filter((item) => item.id !== cut.id));
      setNotice(
        mediaDeleted
          ? `Removed cut ${cut.id} and its MP4.`
          : `Removed cut ${cut.id}. Close any players using its MP4 and restart the studio to retry file deletion.`,
      );
    } catch (e) {
      setNotice(String(e));
    } finally {
      setRemoving(false);
    }
  }
  return (
    <details
      onToggle={async (event) => {
        if (removing) return;
        if (!event.currentTarget.open) {
          select(undefined);
          setCuts(undefined);
          setNotice("");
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
      {notice && <p role="status">{notice}</p>}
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
            disabled={removing}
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
          {earlier.removalBlocker ? (
            <p>
              Cannot remove cut {earlier.id}. {earlier.removalBlocker}
            </p>
          ) : (
            <p>
              <button
                type="button"
                disabled={removing}
                onClick={() => remove(earlier)}
              >
                {removing ? "Removing…" : `Remove cut ${earlier.id}`}
              </button>
            </p>
          )}
        </>
      )}
    </details>
  );
}
