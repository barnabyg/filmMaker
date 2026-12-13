import { test, expect } from "@playwright/test";
import { QwenHandoff } from "../server/qwen.ts";

const qwen = "koboldcpp/Qwen4-35B-A3B-Uncensored-Q4_K_M";

test("render batches release Qwen once and only the next plan reloads it", async () => {
  let model: string | undefined = qwen;
  const events: string[] = [];
  const gpu = new QwenHandoff(
    async () => model,
    async (action) => {
      events.push(action);
      model = action === "Start" ? qwen : undefined;
    },
    async () => {
      events.push("Free");
    },
  );
  const phases: string[] = [];
  const unsubscribe = gpu.subscribe((activity) => phases.push(activity.phase));
  await gpu.beforeSubmit("take1");
  await gpu.beforeSubmit("take1");
  await expect(gpu.plan(true, async () => {})).rejects.toThrow("rendering");
  expect(events).toEqual(["Stop"]);
  for (let i = 0; i < 2; i++)
    await gpu.plan(false, async () => {
      events.push("Plan");
    });
  expect(events).toEqual(["Stop", "Free", "Start", "Plan", "Plan"]);
  expect(phases).toEqual([
    "idle",
    "unloading",
    "idle",
    "releasing",
    "loading",
    "idle",
  ]);
  unsubscribe();
  model = "koboldcpp/AnotherModel";
  await gpu.beforeSubmit("take1");
  expect(events.at(-1)).toBe("Plan");
});

test("render waits for local planning even if planning fails", async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let stopped = false;
  const gpu = new QwenHandoff(
    async () => qwen,
    async () => {
      stopped = true;
    },
  );
  const plan = gpu.plan(false, async () => {
    await pending;
    throw Error("bad proposal");
  });
  const submit = gpu.beforeSubmit("take1");
  await expect(gpu.plan(false, async () => {})).rejects.toThrow(
    "already in progress",
  );
  expect(stopped).toBe(false);
  finish();
  await expect(plan).rejects.toThrow("bad proposal");
  await submit;
  expect(stopped).toBe(true);
});

test("failed GPU transfers never start the competing workload", async () => {
  let model: string | undefined = qwen;
  const events: string[] = [];
  const gpu = new QwenHandoff(
    async () => model,
    async (action) => {
      events.push(action);
      throw Error("busy");
    },
    async () => {
      throw Error("queued");
    },
  );
  const phases: string[] = [];
  gpu.subscribe((activity) => phases.push(activity.phase));
  await expect(gpu.beforeSubmit("take1")).rejects.toThrow("busy");
  model = undefined;
  await expect(
    gpu.plan(false, async () => {
      events.push("Plan");
    }),
  ).rejects.toThrow("queued");
  expect(events).toEqual(["Stop"]);
  expect(phases).toEqual(["idle", "unloading", "idle", "releasing", "idle"]);
});
