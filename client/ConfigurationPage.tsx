import { useCallback, useEffect, useState } from "react";
import type {
  Configuration,
  KoboldConfiguration,
  KoboldSettings,
  PlannerConfiguration,
  PlannerProvider,
} from "../shared/configuration.ts";
import { api, ApiError } from "./api.ts";
import "./configuration.css";

function settingsError(error: unknown) {
  return error instanceof ApiError && error.status === 400
    ? error.message
    : "Settings request failed. Check that the studio is running and try again.";
}

function plannerHealth(current: PlannerConfiguration) {
  if (current.provider === "openai") {
    return current.openAIReady
      ? "OpenAI selected · API key configured. Remote connection unchecked."
      : "OpenAI selected · Unavailable. Set OPENAI_API_KEY and restart the studio.";
  }
  if (current.provider === "custom") {
    return current.customAvailable
      ? "Custom server selected · Configured. Remote connection unchecked."
      : "Custom server unavailable. Choose another provider.";
  }
  if (current.localModel) return `Active model · ${current.localModel}`;
  if (current.qwenState === "unknown")
    return "Local planner check failed. Check the KoboldCpp port and try again.";
  if (current.managedQwen)
    return "Local selected. Plan shots will start Qwen4.";
  return "Local planner unavailable. Start KoboldCpp with a model loaded, then check again.";
}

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
    } catch {
      setError(
        provider
          ? "Planner save failed. Check the studio and retry."
          : "Planner check failed. Check the studio and retry.",
      );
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
                onChange={(event) => {
                  setChoice(event.target.value as PlannerProvider);
                  setError("");
                }}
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
            <span>
              Draft image prompts sends the scenario and visual style to this
              planner. Images stay in the project library.
            </span>
            {current.managedQwen && (
              <span>
                Before rendering, filmMaker closes idle Qwen4 and clears its
                in-memory session. The next local planner request reloads your
                preset.
              </span>
            )}
            {!busy && !error && (
              <span role="status">
                {changed
                  ? "Save to use this provider for all projects."
                  : plannerHealth(current)}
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

function KoboldSetup() {
  const [draft, setDraft] = useState<KoboldSettings>();
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const check = useCallback(async (update?: KoboldSettings) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await api<KoboldConfiguration>(
        "/api/configuration/kobold",
        update,
      );
      setDraft(result.settings);
      setMessage(
        [
          result.restart
            ? "KoboldCpp settings saved. Restart the studio to apply them."
            : update
              ? "KoboldCpp settings saved."
              : "",
          result.settings.manage ? result.limitation : "",
        ]
          .filter(Boolean)
          .join(" "),
      );
    } catch (e) {
      setError(settingsError(e));
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void check();
  }, [check]);
  function change(fields: Partial<KoboldSettings>) {
    if (draft) setDraft({ ...draft, ...fields });
    setMessage("");
    setError("");
  }
  return (
    <>
      <h2>KoboldCpp</h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void check(draft);
        }}
      >
        {draft && (
          <>
            <label>
              KoboldCpp port
              <input
                type="number"
                required
                min={1}
                max={65535}
                disabled={busy}
                value={draft.port || ""}
                onChange={(event) =>
                  change({ port: Number(event.target.value) })
                }
              />
            </label>
            <label>
              Startup
              <select
                disabled={busy}
                value={draft.manage ? "auto" : "manual"}
                onChange={(event) =>
                  change({ manage: event.target.value === "auto" })
                }
              >
                <option value="manual">Start KoboldCpp myself</option>
                <option value="auto">Let filmMaker manage Qwen4</option>
              </select>
            </label>
            {draft.manage ? (
              <>
                <span>
                  On Windows with ComfyUI at 127.0.0.1:8189, filmMaker starts
                  Qwen4 for local planning and closes it when idle before
                  rendering. Only use an installation you trust.
                </span>
                <label>
                  KoboldCpp folder
                  <input
                    required
                    disabled={busy}
                    value={draft.directory}
                    onChange={(event) =>
                      change({ directory: event.target.value })
                    }
                  />
                </label>
                <label>
                  Preset filename
                  <input
                    required
                    disabled={busy}
                    value={draft.preset}
                    onChange={(event) => change({ preset: event.target.value })}
                  />
                </label>
                <span>
                  Keep koboldcpp.exe, the .kcpps preset and
                  Qwen4-35B-A3B-Uncensored-Q4_K_M.gguf in this folder. The
                  preset must use the port above.
                </span>
              </>
            ) : (
              <span>
                Start KoboldCpp with a model loaded on 127.0.0.1 at this port.
                Select Local LLM in the planner to plan shots.
              </span>
            )}
          </>
        )}
        <button disabled={busy} type="submit">
          {busy
            ? "Checking KoboldCpp…"
            : draft
              ? "Save KoboldCpp settings"
              : "Retry"}
        </button>
        {error && <span role="alert">{error}</span>}
        {message && <span role="status">{message}</span>}
      </form>
    </>
  );
}

export function ConfigurationPage() {
  const [status, setStatus] = useState<
    "unchecked" | "checking" | "connected" | "failed"
  >("unchecked");
  async function probe() {
    setStatus("checking");
    try {
      const result = await api<{ connected: boolean }>(
        "/api/configuration/connection",
      );
      setStatus(result.connected ? "connected" : "failed");
    } catch {
      setStatus("failed");
    }
  }
  const [busy, setBusy] = useState(true);
  const [folder, setFolder] = useState("");
  const [report, setReport] = useState<Configuration>();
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
      setSaved(portable !== undefined && !data.problem);
      if (portable !== undefined)
        setStatus(
          data.connected ? "connected" : data.problem ? "failed" : "unchecked",
        );
      setError(data.problem);
    } catch (e) {
      setError(settingsError(e));
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    void check();
  }, [check]);
  const models = report?.models ?? [];
  const missing = models.filter((model) => !model.present).length;
  const recheck = report?.environmentOverride || (report?.portable && !error);
  return (
    <section className="configuration">
      <a href="/">← Projects</a>
      <h1>Configuration</h1>
      <div className="configuration-services">
        <section aria-label="Planner">
          <PlannerSettings />
        </section>
        <section aria-label="Local model">
          <KoboldSetup />
        </section>
        <section aria-label="Rendering">
          <h2>ComfyUI</h2>
          <div className="renderer-connection">
            <span
              role="status"
              className={status === "failed" ? "missing" : undefined}
            >
              {status === "unchecked"
                ? "Connection unchecked"
                : status === "checking"
                  ? "Checking running service…"
                  : status === "connected"
                    ? "ComfyUI is connected."
                    : "Connection failed. Start ComfyUI and check COMFYUI_URL."}
            </span>
            <button
              type="button"
              disabled={busy || status === "checking"}
              onClick={probe}
            >
              Check connection
            </button>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void check(recheck ? undefined : folder);
            }}
          >
            <label>
              ComfyUI portable folder
              <input
                required
                disabled={busy}
                value={folder}
                readOnly={report?.environmentOverride}
                onChange={(event) => {
                  setFolder(event.target.value);
                  setReport(undefined);
                  setSaved(false);
                  setError("");
                }}
              />
            </label>
            {report?.environmentOverride ? (
              <span>
                Using FILMMAKER_COMFYUI_PORTABLE. Unset it and restart to use
                the saved folder.
              </span>
            ) : (
              <span>
                Paste the path to the folder containing <code>ComfyUI</code> and{" "}
                <code>python_embeded</code>. Only use an installation you trust.
                The Windows launcher may start its Python executable when you
                save.
              </span>
            )}
            <button disabled={busy || status === "checking"} type="submit">
              {busy
                ? "Checking…"
                : recheck
                  ? "Check again"
                  : "Save and check models"}
            </button>
          </form>
          {busy && folder && (
            <p role="status">
              Checking the installation. ComfyUI may take a few minutes to
              start.
            </p>
          )}
          {error && <p role="alert">{error}</p>}
          {saved && report && (
            <p role="status">
              Folder saved.{" "}
              {!report.connected && "Restart run.bat to use this installation."}
            </p>
          )}
          {models.length > 0 && (
            <>
              <h3>Required models</h3>
              <p role="status">
                {models.length - missing} of {models.length} present
                {missing > 0 ? ` · ${missing} missing` : ""}
              </p>
              <p>
                Place non-empty files under{" "}
                <code>{report?.portable}/ComfyUI/models</code> using the paths
                below, then check again.
              </p>
              <ul aria-label="Required models">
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
      </div>
    </section>
  );
}
