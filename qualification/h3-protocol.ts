import { setTimeout as sleep } from "node:timers/promises";
import type { WorkflowGraph } from "../server/generator.ts";
import type { Take } from "../shared/types.ts";

interface Shot {
  id: "wide" | "close" | "entrance" | "prop" | "line";
  seed: number;
  action: string;
  sound: string;
  line?: string;
}
const shots: Shot[] = [
  {
    id: "wide",
    seed: 71001,
    action:
      "Locked wide shot. Show the rider head to toe walking across the workshop from screen left to right, reaching the desk by 8 s.",
    sound: "Footsteps and rain.",
  },
  {
    id: "close",
    seed: 71002,
    action:
      "Close-up on the familiar rider's face and helmet. The rider looks down then lifts their eyes to camera by 6 s and holds eye contact.",
    sound: "Quiet breathing over rain.",
  },
  {
    id: "entrance",
    seed: 71003,
    action:
      "Medium wide shot from inside. The rider starts outside, opens the green door inward and crosses the threshold toward camera by 7 s. Remain indoors.",
    sound: "Hinge creak then footsteps.",
  },
  {
    id: "prop",
    seed: 71004,
    action:
      "Medium shot showing the rider and a dark desk lamp. The rider reaches down, switches it on by 6 s and withdraws their hand. Hold on the lit lamp.",
    sound: "A click as the light comes on.",
  },
  {
    id: "line",
    seed: 71005,
    action:
      "Medium close-up. The rider turns toward the camera and speaks once between 2 and 7 s, lips visible throughout.",
    line: "The last train has gone.",
    sound: "Soft rain.",
  },
];
export const profile = "h3-ref2va@1";
export const passes = [
  { pass: "draft", preset: "wide", width: 512, height: 288 },
  { pass: "final", preset: "wide-large", width: 1024, height: 576 },
] as const;

function prompt(shot: Shot) {
  return `subject_definitions:
<Subject 1> is the cyclist in <Picture 1>.
<Subject 2> is the workshop in <Picture 2>.
summary: [reference generation] ${shot.action}
retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - retain the rider's features, mustard coat and white helmet.
<Subject 2> (appears in [Shot 1]): partially_preserved - retain the workshop layout and green door.
detailed_description:
Cinematic natural light. [Shot 1] One continuous ten-second view of <Subject 1> in <Subject 2>. ${shot.action} ${shot.line ? `<Subject 1> (S1) says <d>[English] ${shot.line}</d>` : "No speech."} No text.
overall_soundscape: ${shot.sound}
non_diegetic_music: None.`;
}

export const planned = shots.map((s) => ({ ...s, prompt: prompt(s) }));
export type PlannedShot = (typeof planned)[number];
export const dimensions = [
  "identity",
  "framing",
  "motion",
  "direction",
  "timing",
] as const;
export const criteria = [...dimensions, "sound", "usability"] as const;
export type Criterion = (typeof criteria)[number];

export interface StudyRun {
  profile: string;
  template: WorkflowGraph;
  shots: PlannedShot[];
  passes: unknown;
  attempts: Attempt[];
  environment: unknown;
  backend: string;
}

export interface Attempt {
  shot: string;
  pass: "draft" | "final";
  id: string;
  elapsedMs: number;
  peakVramBytes?: number;
  samples: number;
  take?: Take;
  graph?: WorkflowGraph;
  referenceHashes?: string[];
  file?: string;
  failure?: string;
}

export async function sample(
  backend: string,
  attempt: Pick<Attempt, "samples" | "peakVramBytes">,
  signal: AbortSignal,
) {
  while (!signal.aborted) {
    try {
      const response = await fetch(`${backend}/system_stats`, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      });
      const {
        devices: [gpu],
      } = await response.json();
      const used = gpu.vram_total - gpu.vram_free;
      if (Number.isFinite(used) && used >= 0) {
        attempt.peakVramBytes = Math.max(attempt.peakVramBytes ?? 0, used);
        attempt.samples++;
      }
    } catch {
      /* A missed sample cannot invalidate or resubmit a render. */
    }
    await sleep(1000, undefined, { signal }).catch(() => {});
  }
}
