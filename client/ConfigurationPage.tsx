import { useCallback, useEffect, useState } from "react";
import type { Configuration } from "../shared/configuration.ts";
import { api } from "./api.ts";
import "./configuration.css";

export function ConfigurationPage() {
  const [folder, setFolder] = useState("");
  const [report, setReport] = useState<Configuration>();
  const [busy, setBusy] = useState(true);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const check = useCallback(async (portable?: string) => {
    setBusy(true);
    setError("");
    setReport(undefined);
    try {
      const data = await api<Configuration>(
        "/api/configuration",
        portable === undefined ? undefined : { portable },
      );
      setFolder(data.portable);
      setReport(data);
      if (portable !== undefined) setSaved(true);
      setError(data.problem);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void check();
  }, [check]);
  const models = report?.models ?? [];
  const missing = models.filter((model) => !model.present).length;
  return (
    <section className="configuration">
      <a href="/">← Projects</a>
      <h1>Configuration</h1>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void check(report?.portable && !error ? undefined : folder);
        }}
      >
        <label>
          ComfyUI portable folder
          <input
            required
            disabled={busy}
            value={folder}
            placeholder="C:/ComfyUI_windows_portable"
            onChange={(event) => {
              setFolder(event.target.value);
              setReport(undefined);
              setSaved(false);
              setError("");
            }}
          />
        </label>
        <span>
          Paste the path to the folder containing <code>ComfyUI</code> and{" "}
          <code>python_embeded</code>. Only use an installation you trust. The
          Windows launcher runs its Python executable.
        </span>
        <button disabled={busy} type="submit">
          {busy
            ? "Checking…"
            : report?.portable && !error
              ? "Check again"
              : "Save and check models"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {saved && (
        <p role="status">
          Folder saved. Restart run.bat to use this installation.
        </p>
      )}
      {models.length > 0 && (
        <>
          <h2>Required models</h2>
          <p role="status">
            {models.length - missing} of {models.length} present
            {missing > 0 ? ` · ${missing} missing` : ""}
          </p>
          <p>
            Place non-empty files under{" "}
            <code>{report?.portable}/ComfyUI/models</code> using the paths
            below, then check again.
          </p>
          <ul>
            {models.map(({ file, present }) => (
              <li key={file}>
                <code>{file}</code>
                <strong className={present ? "present" : "missing"}>
                  {present ? "Present" : "Missing"}
                </strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
