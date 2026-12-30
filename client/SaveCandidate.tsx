import { useState } from "react";
import { api } from "./api.ts";

export function SaveCandidate<T>({
  projectId,
  name,
  data,
  onSaved,
}: {
  projectId: string;
  name: string;
  data: unknown;
  onSaved: (item: T) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function promote() {
    setBusy(true);
    setError("");
    try {
      onSaved(await api<T>(`/api/projects/${projectId}/promote`, data));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        aria-label={`Save ${name} to library`}
        disabled={busy}
        onClick={promote}
      >
        Save to library
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}
