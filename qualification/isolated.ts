import { mkdir, writeFile, readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { generate, savedReferences, fetchLocal } from "./isolated-render.ts";
import {
  isolatedVersion,
  observations,
  references,
  shotsFor,
  type Phase,
} from "./isolated-plan.ts";
import { pairedVersion } from "./motion-pair.ts";
import template from "../profiles/h3-ref2va-v1.json" with { type: "json" };

const backend = process.env.COMFYUI_URL;
if (backend !== "http://127.0.0.1:8189")
  throw Error("Use the dedicated generator on 8189.");
const controls = process.env.FILMMAKER_MOTION_CONTROLS;
if (!controls)
  throw Error("Set FILMMAKER_MOTION_CONTROLS to the paired results directory.");
let digest = "";
for (const group of ["development", "holdout"]) {
  const report = JSON.parse(
    await readFile(path.join(controls, `paired-${group}.json`), "utf8"),
  );
  digest ||= report.digest;
  if (
    !digest ||
    report.digest !== digest ||
    report.version !== pairedVersion ||
    report.group !== group ||
    report.passed !== true ||
    report.totals?.correctPasses !== 3 ||
    report.totals.hits !== 9 ||
    report.totals.cases !== 12
  )
    throw Error("Missing successful independent motion controls.");
}
const models = await (
  await fetchLocal(
    `http://127.0.0.1:${process.env.FILMMAKER_VISION_PORT}/api/tags`,
  )
).json();
if (
  !models.models.some(
    (m: { digest: string; name: string }) =>
      m.digest === digest && m.name === process.env.FILMMAKER_VISION_MODEL,
  )
)
  throw Error("Vision evaluator differs from controls.");
const output = path.resolve("projects/isolated", randomUUID());
console.log(output);
await mkdir(output, { recursive: true });
process.env.FILMMAKER_LIBRARY = path.join(output, "evaluation");
const pictures = await savedReferences();
const environment = await (await fetchLocal(`${backend}/system_stats`)).json();
const plan = {
  version: isolatedVersion,
  pairedVersion,
  digest,
  observations,
  references,
  template,
  environment,
  development: shotsFor("development"),
  framing: shotsFor("framing"),
  holdout: shotsFor("holdout"),
  final: shotsFor("final"),
};
await writeFile(path.join(output, "plan.json"), JSON.stringify(plan, null, 2), {
  flag: "wx",
});
async function run(phase: Phase) {
  const folder = path.join(output, phase);
  await mkdir(folder);
  await generate(folder, planUrl, plan[phase], pictures);
  const { evaluate } = await import("./isolated-score.ts");
  return evaluate(folder, planUrl, plan[phase], digest);
}
const planUrl = backend;
const development = await run("development");
const retry = development.retryFraming ? await run("framing") : undefined;
// A framing experiment is diagnostic. Never combine passes from two setups.
const holdout = development.passed ? await run("holdout") : undefined;
const final =
  holdout?.passed && holdout.independentControls
    ? await run("final")
    : undefined;
await writeFile(
  path.join(output, "report.json"),
  JSON.stringify(
    {
      version: isolatedVersion,
      development,
      retry,
      holdout,
      final,
      qualified: false,
    },
    null,
    2,
  ),
  { flag: "wx" },
);
console.log(
  "Development",
  development.passed,
  "holdout",
  holdout?.passed,
  "final",
  final?.passed,
);
