import { heldOutControls } from "./reliability-controls.ts";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { savedPirate, savedStudy } from "./saved-footage.ts";
import { soundEvents } from "./event-sound.ts";
import {
  observe,
  pirateProbes,
  pirateEvents,
  studyEvents,
  studyProbes,
} from "./event-review.ts";
import { studyCut } from "./h3-scoring.ts";
import { visualVersion } from "../shared/visual-review.ts";

const [, , mode, dir] = process.argv;
if (
  !(
    (mode === "--pirate" && dir) ||
    ((mode === "--development" || mode === "--full") && !dir)
  ) ||
  process.argv.length > 4
)
  throw Error(
    "Expected --full, --development or --pirate with a saved study directory.",
  );
if (
  !/^http:\/\/127\.0\.0\.1:\d+$/.test(
    process.env.COMFYUI_URL ?? "http://127.0.0.1:8189",
  )
)
  throw Error("Only use loopback ComfyUI.");
const start = performance.now();
const pirates = await Promise.all(
  (dir
    ? [dir]
    : ["projects/pirate/1798318597505", "projects/pirate/1798320946795"]
  ).map((studyDir) => savedPirate(studyDir)),
);
const study = dir ? undefined : await savedStudy();
const output = path.resolve(
  process.env.FILMMAKER_QUALIFICATION_DIR || "projects/reliability",
  randomUUID(),
);
await mkdir(output, { recursive: true });
process.env.FILMMAKER_LIBRARY = path.join(output, "library");
process.env.FILMMAKER_MANAGE_QWEN = "0";
console.log(output);
const development = [];
for (const pirate of pirates) {
  const result = await observe(pirate.file, pirateProbes(pirate.reference));
  const audio = await soundEvents(pirate.cut, pirate.file, false);
  const events = pirateEvents(result.evidence);
  development.push({
    source: "pirate",
    sha256: pirate.sha256,
    portraitHashes: pirate.portraitHashes,
    events,
    audio,
    ...result,
  });
  console.log(
    "Pirate",
    pirate.sha256.slice(0, 8),
    JSON.stringify(events),
    result.issue ?? "",
  );
}
if (study)
  for (const { file, sha256, shot, pass } of study.clips) {
    const result = await observe(file, studyProbes(shot.id, study.references));
    const audio = await soundEvents(studyCut(shot), file, !shot.line);
    const events = studyEvents(shot.id, result.evidence);
    development.push({
      source: shot.id,
      pass,
      sha256,
      events,
      audio,
      ...result,
    });
    console.log(shot.id, pass, JSON.stringify(events), result.issue ?? "");
  }
const controls =
  mode === "--full" && study
    ? await heldOutControls(study, pirates, output)
    : undefined;
const report = {
  controls,
  version: "events@3",
  entranceRule: "threshold@2",
  evidenceRules: "evidence@2",
  picture: visualVersion,
  qualified: false,
  development,
  seconds: (performance.now() - start) / 1000,
};
const target = path.join(output, "report.json");
await writeFile(target, JSON.stringify(report, null, 2), { flag: "wx" });
console.log(target);
