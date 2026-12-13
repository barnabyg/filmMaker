import { useCallback, useEffect, useState } from "react";
import type {
  Configuration,
  PlannerConfiguration,
  PlannerProvider,
} from "../shared/configuration.ts";
import { api } from "./api.ts";
import "./configuration.css";

function PlannerSettings() {
  const [current, setCurrent] = useState<PlannerConfiguration>();
  const [choice, setChoice] = useState<PlannerProvider>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const load = useCallback(async (provider?: PlannerProvider) => {
    setBusy(true);
    setError("");
    try {
      const data = await api<PlannerConfiguration>(
        "/api/configuration/planner",
        provider ? { provider } : undefined,
      );
      setCurrent(data);
      setChoice(data.provider);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const changed = choice !== current?.provider;
  return (
    <>
      <h2>Storyboard planner</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void load(changed ? choice : undefined);
        }}
      >
        {current && (
          <>
            <label>
              LLM provider
              <select
                disabled={busy}
                value={choice}
                onChange={(event) =>
                  setChoice(event.target.value as PlannerProvider)
                }
              >
                <option value="local">Local LLM (KoboldCpp)</option>
                <option value="openai">OpenAI API</option>
                {(current.customAvailable || current.provider === "custom") && (
                  <option value="custom" disabled={!current.customAvailable}>
                    Custom server
                  </option>
                )}
              </select>
            </label>
            <span>
              {choice === "local"
                ? `Plan shots uses the model loaded at 127.0.0.1:${current.localPort}. Film data stays on this computer.`
                : choice === "openai"
                  ? `Plan shots sends your brief, storyboard and reference descriptions to OpenAI (${current.openAIModel}).`
                  : "Plan shots uses the server configured by FILMMAKER_PLANNER_BASE_URL."}
            </span>
            {current.managedQwen && (
              <span>
                Before rendering, filmMaker closes idle Qwen4 and clears its
                in-memory session. The next local Plan shots request reloads
                your preset.
              </span>
            )}
            {!busy && (
              <span role="status">
                {changed
                  ? "Save to use this provider for all projects."
                  : choice === "local"
                    ? current.localModel
                      ? `Active model · ${current.localModel}`
                      : current.managedQwen
                        ? "Local selected. Plan shots will start Qwen4."
                        : "Local selected. Start KoboldCpp with a model loaded, then check again."
                    : choice === "openai"
                      ? current.openAIReady
                        ? "OpenAI selected · API key configured"
                        : "OpenAI selected. Set OPENAI_API_KEY and restart the studio."
                      : current.customAvailable
                        ? "Custom server selected"
                        : "Custom server unavailable. Choose another provider."}
              </span>
            )}
          </>
        )}
        <button disabled={busy} type="submit">
          {busy
            ? "Checking planner…"
            : changed
              ? "Save planner"
              : "Check planner"}
        </button>
        {error && <span role="alert">{error}</span>}
      </form>
    </>
  );
}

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
      <PlannerSettings />
      <h2>ComfyUI</h2>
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
