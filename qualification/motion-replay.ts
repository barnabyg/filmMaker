// Evidence collection is intentionally independent of the decision rules.
// Recompute diagnostic reports from frozen observations without another render.
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { savedPirate } from "./saved-footage.ts";
import { pirateShots } from "./pirate-shots.ts";
import { timelineProbes, sequence, panorama } from "./temporal.ts";
import { observe, type Probe } from "./event-review.ts";
import { monitor, source as memorySource } from "./motion-memory.ts";

const backend = process.env.COMFYUI_URL;
if (!backend || !/^http:\/\/127\.0\.0\.1:\d+$/.test(backend))
  throw Error("Expected a loopback generator.");
const output = path.resolve(
  process.env.FILMMAKER_QUALIFICATION_DIR ?? "projects/reliability",
  randomUUID(),
);
await mkdir(output, { recursive: true });
console.log(output);
process.env.FILMMAKER_LIBRARY = path.join(output, "evaluation");
process.env.FILMMAKER_MANAGE_QWEN = "0";
let digest: string | undefined;
for (const [i, id] of [
  "1798318597505",
  "1798320946795",
  "1798377561932",
].entries()) {
  const start = Date.now();
  const source = await savedPirate(path.resolve("projects/pirate", id));
  const shots = pirateShots(source);
  const probes: Probe[] = timelineProbes(shots, source.reference);
  // These are pre-registered follow-ups to ambiguous findings in #98.
  // Never compare contacts on opposite sides of the cut as one movement.
  const within = (anchor: number, n: number) =>
    shots.some(
      (s) =>
        s.startFrame <= Math.min(anchor, n) && s.endFrame > Math.max(anchor, n),
    );
  if (i === 1) {
    for (const frame of [327, 330, 333, 335].filter((n) => within(330, n))) {
      if (frame !== 330) probes.push(...panorama(frame));
      probes.push({ question: "separation", frame });
    }
    if (within(396, 441)) probes.push(...sequence(396, 420, 441));
  }
  if (i === 2) {
    for (const frame of [209, 211, 213, 215].filter((n) => within(215, n))) {
      probes.push({ question: "cuffs", frame, reference: source.reference });
      if (frame !== 215)
        probes.push({
          question: "sleeves",
          frame,
          reference: source.reference,
        });
      if (frame !== 215)
        probes.push(
          { question: "cuffs", frame: 215, reference: frame },
          { question: "sleeves", frame: 215, reference: frame },
        );
    }
    if (within(270, 286)) probes.push(...sequence(270, 278, 286));
    for (const frame of [157, 162, 174, 186, 353, 355, 359, 361])
      probes.push(...panorama(frame));
  }
  for (const p of probes.filter((p) => p.question === "slide"))
    probes.push({ ...p, question: "sections" });
  const unique = [
    ...new Map(
      probes.map((p) => [
        [
          p.question,
          p.frame,
          p.middle,
          p.region,
          typeof p.reference === "string" ? "portrait" : p.reference,
        ].join(":"),
        p,
      ]),
    ).values(),
  ];
  const controller = new AbortController(),
    stats = { samples: 0, peakVramBytes: 0 };
  const sampling = monitor(backend, stats, controller.signal);
  try {
    const seen = await observe(source.file, unique);
    digest ??= seen.digest;
    const report = {
      id,
      version: "motion-probes@1",
      sha256: source.sha256,
      shots,
      ...seen,
      memorySource: memorySource(),
      ...stats,
      evaluationMs: Date.now() - start,
    };
    await writeFile(
      path.join(output, `${id}.json`),
      JSON.stringify(report, null, 2),
      { flag: "wx" },
    );
    console.log(id, unique.length, report.evaluationMs, stats.peakVramBytes);
    if (!digest || seen.issue || seen.digest !== digest || !stats.samples)
      throw Error(
        seen.issue || "Incomplete observations or inconsistent model.",
      );
  } finally {
    controller.abort();
    await sampling;
  }
}
const { study } = await import("./motion-study.ts");
await study(output, backend);
