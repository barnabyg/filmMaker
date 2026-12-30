import { useState } from "react";
import type { ImportPreview } from "../shared/studio-archive.ts";

export function StudioImport({ onImported }: { onImported: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<{
    file: File;
    preview: ImportPreview;
  }>();
  async function submit(file: File, token?: string) {
    setError("");
    setReview(undefined);
    setBusy(true);
    try {
      const response = await fetch("/api/studio-import", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          ...(token ? { "X-Studio-Preview": token } : {}),
        },
        body: file,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (token) {
        setOpen(false);
        onImported();
      } else setReview({ file, preview: data });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }
  const preview = review?.preview;
  if (!open)
    return (
      <button type="button" aria-expanded={open} onClick={() => setOpen(true)}>
        Import library
      </button>
    );
  return (
    <fieldset disabled={busy}>
      <legend>Import library</legend>
      <label>
        Studio ZIP
        <input
          type="file"
          accept=".zip"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void submit(file);
          }}
        />
      </label>
      {busy && <p role="status">Checking archive…</p>}
      {error && <p role="alert">{error}</p>}
      {preview && (
        <>
          <p>
            {preview.changes.length}{" "}
            {preview.changes.length === 1 ? "entry" : "entries"} ·{" "}
            {preview.media} media {preview.media === 1 ? "file" : "files"} ·{" "}
            {preview.bytes.toLocaleString()} bytes unpacked
          </p>
          <ul>
            {preview.changes.map((c) => (
              <li key={c.id}>
                {c.action} {c.kind} “{c.name}” · {c.id.slice(0, 8)}
              </li>
            ))}
          </ul>
          {preview.changes.some((c) => c.action === "Conflict") ? (
            <p role="alert">
              Resolve conflicting revisions before importing this collection.
            </p>
          ) : (
            <button
              type="button"
              onClick={() => submit(review.file, preview.token)}
            >
              Confirm import
            </button>
          )}
        </>
      )}
      <button
        type="button"
        onClick={() => {
          setOpen(false);
          setReview(undefined);
          setError("");
        }}
      >
        Cancel import
      </button>
    </fieldset>
  );
}
