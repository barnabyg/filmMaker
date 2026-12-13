import type { ShotProgress } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";
import { backend, type WorkflowGraph } from "./generator.ts";

type Activity = Pick<
  ShotProgress,
  "operation" | "step" | "advancedAt" | "lastBackendUpdate"
>;
const live = new Map<string, Activity>();

export function activityFor(take: Take) {
  const current = live.get(take.id);
  if (!current) return;
  return {
    ...current,
    lastBackendUpdate:
      Math.max(current.lastBackendUpdate ?? 0, take.lastBackendUpdate ?? 0) ||
      undefined,
  };
}

function describe(type: string) {
  if (type.includes("Sampler")) return "Sampling";
  if (type.includes("Loader")) return "Loading models";
  if (type.includes("TextEncode")) return "Encoding prompt";
  if (type.includes("VAEDecode")) return "Decoding frames";
  if (type.includes("Video")) return "Processing video";
  return type;
}

// Steps are transient and scoped to a single node. HTTP history remains authoritative.
export function trackRender(take: Take) {
  let socket: WebSocket | undefined;
  let lastNode = "";
  function report(operation: string, step?: Activity["step"]) {
    live.set(take.id, {
      operation,
      step,
      advancedAt: Date.now(),
      lastBackendUpdate: take.lastBackendUpdate,
    });
  }
  report("Preparing inputs");
  function connect(graph: WorkflowGraph) {
    if (!take.shotId) return;
    report("Waiting for ComfyUI");
    try {
      const url = new URL("/ws", backend);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("clientId", take.id);
      socket = new WebSocket(url);
    } catch {
      report("Step updates unavailable");
      return;
    }
    socket.onclose = () => report("Step updates unavailable");
    socket.onmessage = ({ data }) => {
      if (typeof data !== "string" || !take.submission?.promptId) return;
      let event: {
        type?: string;
        data?: {
          prompt_id?: string;
          node?: string;
          value?: number;
          max?: number;
        };
      };
      try {
        event = JSON.parse(data);
      } catch {
        return;
      }
      const info = event?.data;
      if (info?.prompt_id !== take.submission.promptId) return;
      if (typeof info.node !== "string" && typeof info.node !== "number")
        return;
      const node = String(info.node);
      if (!Object.hasOwn(graph, node)) return;
      const operation = describe(graph[node].class_type);
      if (event.type === "progress" || event.type === "executing")
        take.lastBackendUpdate = Date.now();
      if (event.type === "executing") {
        lastNode = node;
        report(operation);
      } else if (event.type === "progress") {
        const { value, max } = info;
        if (
          typeof value !== "number" ||
          !Number.isFinite(value) ||
          typeof max !== "number" ||
          !Number.isFinite(max) ||
          value < 0 ||
          max <= 0 ||
          value > max
        )
          return;
        const prior = live.get(take.id)?.step;
        if (node === lastNode && prior?.value === value && prior?.max === max)
          return;
        lastNode = node;
        report(operation, { value, max });
      }
    };
  }
  function close() {
    if (socket) {
      socket.onmessage = null;
      socket.onclose = null;
      socket.close();
      socket = undefined;
    }
  }
  return {
    connect,
    collecting() {
      close();
      report("Retrieving media");
    },
    verifying() {
      report("Verifying media");
    },
    stop() {
      close();
      live.delete(take.id);
    },
  };
}
