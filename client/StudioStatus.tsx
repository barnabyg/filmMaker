import {
  createContext,
  useContext,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import type {
  GpuActivity,
  StudioActivity,
  PlannerConfiguration,
} from "../shared/configuration.ts";
import { elapsed } from "./FilmJob.tsx";
import { api } from "./api.ts";

function selection(config: PlannerConfiguration) {
  if (config.provider === "openai") return `OpenAI · ${config.openAIModel}`;
  if (config.provider === "custom")
    return `Custom · ${config.customModel ?? "Unavailable"}`;
  const model = config.localModel?.replace(/^koboldcpp\//i, "");
  if (model && /^Qwen4-35B(?:-|$)/i.test(model)) return "Local · Qwen4 35B";
  return `Local · ${model ?? (config.managedQwen ? "Qwen4 35B" : "KoboldCpp")}`;
}

function PlannerStatus({ phase }: { phase: GpuActivity["phase"] }) {
  const [config, setConfig] = useState<PlannerConfiguration>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let pending = false;
    const refresh = async () => {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const data = await api<PlannerConfiguration>(
          "/api/configuration/planner",
        );
        if (active) {
          setConfig(data);
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      } finally {
        pending = false;
      }
    };
    // Refresh immediately when a handoff ends, even between polling ticks.
    if (phase === "idle") void refresh();
    const timer = setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [phase]);
  const state =
    phase === "loading" || phase === "unloading"
      ? phase
      : failed
        ? "unknown"
        : (config?.qwenState ?? "checking");
  return (
    <div className="planner-status">
      <span className="planner-choice">
        <span>Planner</span>{" "}
        {failed ? "Unavailable" : config ? selection(config) : "Checking…"}
      </span>
      <span className="qwen-state" data-state={state}>
        Qwen4 {state === "unknown" ? "status unknown" : state}
      </span>
    </div>
  );
}

const messages = {
  releasing: "Freeing ComfyUI memory for Qwen4",
  loading: "Loading Qwen4",
  unloading: "Unloading Qwen4",
};

const Activity = createContext<{ state?: StudioActivity; offline: boolean }>({
  offline: false,
});

export function ActivityProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StudioActivity>();
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const events = new EventSource("/api/gpu-activity");
    events.onmessage = (event) => {
      setState(JSON.parse(event.data));
      setOffline(false);
    };
    events.onerror = () => {
      setState(undefined);
      setOffline(true);
    };
    return () => events.close();
  }, []);
  return (
    <Activity.Provider value={{ state, offline }}>{children}</Activity.Provider>
  );
}

export function PlanningStatus({
  request,
}: {
  request: { id: string; started: number };
}) {
  const { state, offline } = useContext(Activity);
  const plan = state?.tasks.find((task) => task.plan?.id === request.id)?.plan;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const phase = state?.handoff.phase;
  const stage = offline
    ? "Progress unavailable · Reconnecting…"
    : (plan?.stage ??
      (phase && phase !== "idle" ? messages[phase] : "Preparing planner"));
  const quiet = Math.floor((now - (plan?.updated ?? request.started)) / 1000);
  return (
    <span className="planning-status">
      <strong role="status">{stage}</strong>
      <span> · {elapsed(now - request.started)} elapsed</span>
      {!!plan?.characters && (
        <span> · {plan.characters.toLocaleString()} characters received</span>
      )}
      {!offline && quiet >= 5 && (
        <span> · No update for {elapsed(quiet * 1000)}</span>
      )}
    </span>
  );
}

export function StudioStatus({
  statusRef,
  job,
  operation,
  onJob,
}: {
  statusRef: (element: HTMLElement | null) => void;
  job: string;
  operation: string;
  onJob: () => void;
}) {
  const { state, offline } = useContext(Activity);
  const phase = state?.handoff.phase ?? "idle";
  const tasks = state?.tasks ?? [];
  const pending = !state
    ? offline
      ? "Activity unavailable · Reconnecting…"
      : "Connecting…"
    : operation;
  return (
    <footer className="studio-status" ref={statusRef}>
      <div role="status" aria-label="Studio status" aria-atomic="true">
        <div className="current-activity">
          {(phase !== "idle" || tasks.length > 0 || operation) && (
            <span className="gpu-spinner" aria-hidden="true" />
          )}
          {phase !== "idle" ? (
            <strong>{messages[phase]}</strong>
          ) : tasks.length ? (
            tasks.map(({ id, activity, model }) => (
              <span key={id}>
                <strong>{activity}</strong>
                {model && <b>{model}</b>}
              </span>
            ))
          ) : pending || !job ? (
            <strong>{pending || "Idle"}</strong>
          ) : null}
          <button type="button" id="film-status" hidden={!job} onClick={onJob}>
            {job}
          </button>
        </div>
        <PlannerStatus phase={phase} />
      </div>
    </footer>
  );
}
