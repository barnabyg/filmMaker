import type {
  PlanProgress,
  StudioActivity,
  StudioTask,
} from "../shared/configuration.ts";
import { qwen } from "./qwen.ts";

let nextId = 0;
const tasks = new Set<StudioTask>();
const listeners = new Set<(state: StudioActivity) => void>();
let handoff: StudioActivity["handoff"] = { phase: "idle" };

function publish() {
  for (const listener of listeners) listener({ handoff, tasks: [...tasks] });
}

qwen?.subscribe((state) => {
  handoff = state;
  publish();
});

export function subscribeActivity(listener: (state: StudioActivity) => void) {
  listeners.add(listener);
  listener({ handoff, tasks: [...tasks] });
  return () => listeners.delete(listener);
}

export function beginTask(activity: string, model?: string) {
  const task: StudioTask = { id: ++nextId, activity, model };
  tasks.add(task);
  publish();
  return {
    update(activity: string, model?: string) {
      if (task.activity === activity && task.model === model) return;
      Object.assign(task, { activity, model });
      publish();
    },
    progress(plan: PlanProgress) {
      task.plan = plan;
      publish();
    },
    stop() {
      tasks.delete(task);
      publish();
    },
  };
}
