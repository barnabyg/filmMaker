import { useEffect, useState } from "react";
import type { GpuActivity } from "../shared/configuration.ts";

const idle: GpuActivity = { phase: "idle" };
const messages = {
  releasing: "Freeing ComfyUI memory for Qwen4…",
  loading: "Loading Qwen4 for shot planning…",
  unloading: "Unloading Qwen4 for rendering…",
};

export function useGpuActivity() {
  const [activity, setActivity] = useState<GpuActivity>(idle);
  useEffect(() => {
    const events = new EventSource("/api/gpu-activity");
    events.onmessage = (event) => setActivity(JSON.parse(event.data));
    events.onerror = () => setActivity(idle);
    return () => events.close();
  }, []);
  return activity;
}

export function GpuNotice({ activity }: { activity: GpuActivity }) {
  return (
    <div role="status" aria-label="GPU activity" aria-atomic="true">
      <span>GPU handoff</span>
      {activity.phase === "idle" ? (
        <strong>Idle</strong>
      ) : (
        <div className="gpu-notice">
          <span className="gpu-spinner" aria-hidden="true" />
          {messages[activity.phase]}
        </div>
      )}
    </div>
  );
}
