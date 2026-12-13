import { useEffect, useState } from "react";
import type {
  GpuActivity,
  PlannerConfiguration,
} from "../shared/configuration.ts";
import { api } from "./api.ts";

function selection(config: PlannerConfiguration) {
  if (config.provider === "openai") return `OpenAI · ${config.openAIModel}`;
  if (config.provider === "custom")
    return `Custom · ${config.customModel ?? "Unavailable"}`;
  const model = config.localModel?.replace(/^koboldcpp\//i, "");
  if (model && /^Qwen4-35B(?:-|$)/i.test(model)) return "Local · Qwen4 35B";
  return `Local · ${model ?? (config.managedQwen ? "Qwen4 35B" : "KoboldCpp")}`;
}

export function PlannerStatus({ phase }: { phase: GpuActivity["phase"] }) {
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
    <div
      className="planner-status"
      role="status"
      aria-label="Planner and Qwen4"
      aria-atomic="true"
    >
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
