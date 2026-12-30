import { useState } from "react";
import {
  decisions,
  type Decision,
  type ImportPreview,
} from "../shared/studio-archive.ts";

export function StudioImport({ onImported }: { onImported: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<{
    file: File;
    preview: ImportPreview;
  }>();
  const [choices, setChoices] = useState<Record<string, Decision>>({});
  function choice(c: ImportPreview["changes"][number]) {
    return choices[c.id] ?? (c.action === "Older ancestor" ? "K" : "");
  }
  async function submit(file: File, token?: string) {
    const codes = review?.preview.changes.map((c) => choice(c) || "-").join("");
    setChoices({});
    setError("");
    setReview(undefined);
    setBusy(true);
    try {
      const response = await fetch("/api/studio-import", {
        method: "POST",
        headers: {
          "Content-Type": "application/octet-stream",
          ...(token
            ? {
                "X-Studio-Preview": token,
                ...(codes && /[KAC]/.test(codes)
                  ? { "X-Studio-Decisions": codes }
                  : {}),
              }
            : {}),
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
                {c.sameName && (
                  <strong> · Same name, distinct identities</strong>
                )}
                {c.local && c.action !== "Skip" && (
                  <>
                    <p>
                      Local “{c.local.name}” ({c.local.revision.slice(0, 8)}) →
                      incoming ({c.local.incoming.slice(0, 8)}).{" "}
                      {c.local.fields.length
                        ? `Changed ${c.local.fields.join(", ")}`
                        : "Same current details."}
                    </p>
                    {c.action === "Conflict" && (
                      <p>
                        Incompatible revision identities. Adoption unavailable.
                      </p>
                    )}
                    <label>
                      Decision for {c.name}
                      <select
                        value={choice(c)}
                        onChange={(e) =>
                          setChoices({
                            ...choices,
                            [c.id]: e.target.value as Decision,
                          })
                        }
                      >
                        <option value="" disabled>
                          Choose…
                        </option>
                        {(["K", "A", "C"] as const).map((code) =>
                          code === "A" && c.action === "Conflict" ? null : (
                            <option key={code} value={code}>
                              {decisions[code]}
                            </option>
                          ),
                        )}
                      </select>
                    </label>
                    {choice(c) && (
                      <p>
                        {choice(c) === "K"
                          ? "Keep local history unchanged."
                          : choice(c) === "C"
                            ? "Keep local and add a distinct entry with incoming history."
                            : "Make incoming current and retain local history."}
                      </p>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
          <p>Film selections stay pinned.</p>
          <button
            type="button"
            disabled={preview.changes.some(
              (c) => c.local && c.action !== "Skip" && !choice(c),
            )}
            onClick={() => submit(review.file, preview.token)}
          >
            Confirm import
          </button>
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
