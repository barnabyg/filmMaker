import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { runQualification } from "../tests/run-qualification.ts";
import { sample } from "./h3-protocol.ts";
import { savedPirate } from "./saved-footage.ts";
import { observe } from "./event-review.ts";
import { controlSummary } from "./reliability-controls.ts";
import {
  pirateVersion,
  sequence,
  panorama,
  portraitChecks,
} from "./temporal.ts";
import { sky, temporalCases } from "./temporal-cases.ts";
import { fileURLToPath } from "node:url";

const backend = process.env.COMFYUI_URL;
if (!backend || !/^http:\/\/127\.0\.0\.1:\d+$/.test(backend))
  throw Error("Use a loopback generator.");
const output = path.resolve(
  process.env.FILMMAKER_QUALIFICATION_DIR ?? "projects/reliability",
  randomUUID(),
);
await mkdir(output, { recursive: true });
console.log(output);
process.env.FILMMAKER_LIBRARY = path.join(output, "evaluation");
process.env.FILMMAKER_MANAGE_QWEN = "0";
const dirs = ["1798318597505", "1798320946795", "1798377561932"].map((d) =>
  path.resolve("projects/pirate", d),
);
const [a, b, c] = await Promise.all(dirs.map((d) => savedPirate(d)));
const controller = new AbortController(),
  stats = { peakVramBytes: 0, samples: 0 };
const sampling = sample(backend, stats, controller.signal);
const start = Date.now();
try {
  const faces = [24, 48, 336, 345].flatMap((frame) =>
    portraitChecks(frame, a.reference),
  );
  const detail = [276, 300].flatMap((frame) => [
    { frame, question: "hands" as const },
    { frame, question: "visibleFace" as const },
  ]);
  const observations = [
    await observe(a.file, faces),
    await observe(b.file, sequence(396, 420, 441)),
    await observe(c.file, [
      ...detail,
      ...sky.flatMap(panorama),
      ...sequence(270, 278, 286),
      ...sequence(286, 278, 270),
      ...sequence(288, 288, 288),
    ]),
  ];
  const cases = temporalCases(observations);
  const report = {
    version: pirateVersion,
    sourceHashes: [a, b, c].map((s) => s.sha256),
    observations,
    cases,
    development: controlSummary(cases),
    independentHoldouts: 0,
    qualified: false,
    ...stats,
    evaluationMs: Date.now() - start,
  };
  await writeFile(
    path.join(output, "controls.json"),
    JSON.stringify(report, null, 2),
    { flag: "wx" },
  );
  console.log(report.development.totals);
  if (
    observations.some(
      (r) => !r.digest || r.issue || r.digest !== observations[0].digest,
    )
  )
    throw Error("Incomplete controls. Check the evaluator.");
} finally {
  controller.abort();
  await sampling;
}
for (const dir of dirs) {
  const folder = path.join(output, path.basename(dir));
  await runQualification(
    [
      fileURLToPath(new URL("./score-pirate.ts", import.meta.url)),
      dir,
      "draft",
      folder,
    ],
    3 * 3600000,
    {
      COMFYUI_URL: backend,
      FILMMAKER_LIBRARY: path.join(output, "replay"),
      FILMMAKER_VISION_MODEL: process.env.FILMMAKER_VISION_MODEL,
      FILMMAKER_VISION_PORT: process.env.FILMMAKER_VISION_PORT,
    },
  );
  const score = JSON.parse(
    await readFile(path.join(folder, "draft-score.json"), "utf8"),
  );
  console.log(
    path.basename(dir),
    score.verdict,
    score.failed,
    score.unresolved,
    score.evaluationMs,
    score.peakVramBytes,
  );
}
