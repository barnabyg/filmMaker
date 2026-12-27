import { createHash } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import path from "node:path";
import { checkContinuity, type Fact } from "../shared/continuity.ts";
import {
  identityKind,
  identityVersion,
  visibleIdentities,
} from "../shared/identity.ts";
import { identityProbes } from "../server/identity-review.ts";
import { savedPirate, savedStudy } from "./saved-footage.ts";
import { monitor } from "./motion-memory.ts";
import type { VisualFrame } from "../shared/visual-review.ts";
import type { Cut } from "../shared/film.ts";
import { identityPictures } from "../server/identity-pictures.ts";

const backend = process.env.COMFYUI_URL;
if (
  backend !== "http://127.0.0.1:8189" ||
  process.env.FILMMAKER_MOTION_DEVICE !== "nvidia:0"
)
  throw Error("Use the identity study launcher.");
if (!process.env.FILMMAKER_LIBRARY) throw Error("Missing study library.");
const dir = path.dirname(process.env.FILMMAKER_LIBRARY);
await mkdir(dir, { recursive: true });
console.log("Study", dir);
process.env.FILMMAKER_MANAGE_QWEN = "0";
const save = (name: string, value: unknown) =>
  writeFile(path.join(dir, `${name}.json`), JSON.stringify(value, null, 2), {
    flag: "wx",
  });
const hash = async (file: string) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
const { readFrames } = await import("../server/visual-review.ts");
const { inspectIdentities } = await import("../server/local-vision.ts");
const { generatePictures } = await import("../server/references.ts");
const { createProject, db } = await import("../server/store.ts");
const { projectImages } = await import("../server/assets.ts");
const { inspectReferences } = await import("../server/reference-review.ts");
const { saveGuidedReference } = await import(
  "../server/reference-submission.ts"
);
const { referenceGraph } = await import("../server/generator.ts");
const courier = "projects/courier/1798398475266";
const { cut, exported }: { cut: Cut; exported: { sha256: string } } =
  JSON.parse(await readFile(path.join(courier, "draft.json"), "utf8"));
const pirate = await savedPirate(path.resolve("projects/pirate/1798377561932"));
const { clips } = await savedStudy();

function fact(
  subject: string,
  attribute: string,
  start: string,
  change = "",
  end = "",
): Fact {
  return {
    subject,
    attribute,
    start,
    change,
    end: end || start,
    reason: "",
    ...(identityKind(attribute) && { identity: true }),
  };
}
// Historical plans have no identity tracks. State the proposed design in
// advance as a comparison target, never as a label for what was generated.
const box = fact(
  "Red box",
  "prop identity",
  "rectangular red lacquer box with a single brass clasp",
);
const shop = fact(
  "Wooden counter",
  "setting identity",
  "bare wooden counter against a cream wall",
);
const delivery = checkContinuity(cut.board.shots).map(({ conditions }, i) => ({
  conceal: i < 3 ? "pocket watch" : "",
  conditions: [
    box,
    shop,
    ...conditions.filter((f) => f.subject === box.subject),
    ...(i === 3 ? [fact(box.subject, "lining", "dark blue velvet")] : []),
  ],
}));
const telescope = [
  fact("Brass telescope", "prop identity", "brass tube with two dark bands"),
  fact(
    "Brass telescope",
    "length",
    "compact",
    "sections slide apart",
    "extended",
  ),
];
const lamp = [
  fact("Desk lamp", "prop identity", "desk lamp with a single shade"),
  fact("Desk lamp", "power", "off", "rider switches it on", "on"),
];
const inputs = [
  {
    name: "courier",
    file: path.join(courier, "draft.mp4"),
    sha256: exported.sha256,
    frames: delivery.map((_, i) => [0, 60, 119].map((f) => f + i * 120)),
    states: delivery,
  },
  {
    name: "pirate",
    file: pirate.file,
    sha256: pirate.sha256,
    frames: [[216, 276, 335]],
    states: [{ conditions: telescope }],
  },
  ...clips
    .filter((c) => c.shot.id === "prop")
    .map((c) => ({
      name: `lamp-${c.pass}`,
      file: c.file,
      sha256: c.sha256,
      frames: [[0, 120, 239]],
      states: [{ conditions: lamp }],
    })),
];
const props = delivery.map(({ conditions }) => visibleIdentities(conditions));
const settings = props.map(
  (visible, i) =>
    identityPictures(
      visible,
      i === 3
        ? [
            {
              role: "Setting",
              subject: "Counter",
              details: "one silver pocket watch resting inside the box",
            },
          ]
        : [],
      i === 3,
    )[0],
);
if (
  !settings.every((s) => s.stillLife) ||
  !settings
    .slice(0, 3)
    .every(
      (s) =>
        s.details === settings[0].details && !/watch|velvet/i.test(s.details),
    ) ||
  !settings[3].details.includes("watch")
)
  throw Error("Unexpected opening states.");
const stills = [settings[0], settings[3]];
const version = "identity-study@4";
const mode = process.argv[2];
if (mode !== "Identity" && mode !== "IdentityReplay")
  throw Error("Choose an identity study mode.");
const replay = mode === "IdentityReplay";
const saved = "projects/identity/c874ebf6-e08d-4f67-8cc8-e0d171fa82d2";
const files = [
  "shared/identity.ts",
  "server/identity-review.ts",
  "server/identity-pictures.ts",
  "server/reference-review.ts",
  "server/references.ts",
  "server/local-vision.ts",
  "server/join-evidence.ts",
  "profiles/wan-opening-still-v1.json",
  "profiles/wan-opening-v1.json",
  "qualification/identity-study.ts",
];
await save("plan", {
  version,
  identityVersion,
  inputs,
  settings,
  maxStills: replay ? 0 : 2,
  ...(replay && { saved, source: await hash(path.join(saved, "stills.json")) }),
  maxVideos: 0,
  node: process.version,
  hashes: Object.fromEntries(
    await Promise.all(files.map(async (f) => [f, await hash(f)])),
  ),
});
const stats = { peakVramBytes: 0, samples: 0 };
const stop = new AbortController();
const sampling = monitor(backend, stats, stop.signal);
const started = Date.now();
const stages: unknown[] = [];
const jobs = new Set<string>();
try {
  let digest = "";
  for (const { name, file, sha256, frames, states } of inputs) {
    if ((await hash(file)) !== sha256) throw Error("Source mismatch.");
    const start = Date.now();
    const sampled: VisualFrame[][] = await readFrames(
      file,
      frames,
      600000,
      416,
    );
    const report = await inspectIdentities(identityProbes(states, sampled));
    const stage = {
      name,
      elapsedMs: Date.now() - start,
      verdicts: report.findings.map((f) => f.verdict),
    };
    stages.push(stage);
    await save(name, { ...stage, ...report, sha256 });
    console.log(name, stage.elapsedMs, stage.verdicts.join(" "));
    digest ||= report.digest;
    if (report.issue || !digest || report.digest !== digest)
      throw Error(report.issue ?? "Changed evaluator");
  }
  if (replay) {
    const startedAt = Date.now();
    const record = JSON.parse(
      await readFile(path.join(saved, "stills.json"), "utf8"),
    );
    const views: VisualFrame[] = [];
    for (const [i, image] of record.images.entries()) {
      const file = path.join(
        saved,
        "library",
        record.project.id,
        "images",
        `${image.id}.png`,
      );
      const bytes = await readFile(file);
      if (
        createHash("sha256").update(bytes).digest("hex") !== image.sha256 ||
        image.generated.details !== stills[i].details
      )
        throw Error("Saved still mismatch.");
      views.push({ frame: i, jpeg: bytes.toString("base64") });
    }
    if (views.length !== 2) throw Error("Missing reference pair.");
    const result = await inspectIdentities([
      {
        subject: box.subject,
        kind: "identity",
        attribute: "appearance",
        expected: box.start,
        shot: 4,
        anchor: 0,
        views,
      },
    ]);
    await save("comparison", result);
    if (result.issue || result.digest !== digest)
      throw Error(result.issue ?? "Changed evaluator");
    stages.push({
      name: "comparison",
      elapsedMs: Date.now() - startedAt,
      verdicts: result.findings.map((f) => f.verdict),
    });
  } else {
    const project = createProject("Identity references");
    const remember = saveGuidedReference(project.id);
    const start = Date.now();
    await generatePictures(project.id, stills, undefined, (job, rejected) => {
      if (typeof job !== "string") {
        jobs.add(job.id);
        if (jobs.size > 2) throw Error("Still budget exhausted.");
      }
      remember(job, rejected);
    });
    const images = projectImages(project.id);
    if (images.length !== 2) throw Error("Expected the two new images.");
    const render = {
      name: "stills",
      elapsedMs: Date.now() - start,
      project,
      images,
      graphs: images.map((image) => {
        const preset = image.generated;
        if (!preset) throw Error("Expected generated image.");
        return referenceGraph(preset.prompt, preset.seed, image.id, preset);
      }),
    };
    stages.push({ name: render.name, elapsedMs: render.elapsedMs });
    await save("stills", render);
    const evaluation = Date.now();
    try {
      const failures = await inspectReferences(
        project.id,
        settings.map((s, i) => ({
          image: images[i === 3 ? 1 : 0],
          shot: i + 1,
          portrait: false,
          props: props[i].filter((p) => p.kind === "prop"),
          visibility: {
            still: s.details,
            conceal: i === 3 ? "" : "pocket watch",
            view: "",
            mustShow: "",
            mayShow: "",
          },
        })),
      );
      stages.push({
        name: "screen",
        elapsedMs: Date.now() - evaluation,
        failures,
      });
    } catch (error) {
      stages.push({
        name: "screen",
        elapsedMs: Date.now() - evaluation,
        blocked: (error as Error).message,
      });
    }
    const record = db
      .prepare("SELECT record FROM reference_checks WHERE project_id=?")
      .get(project.id);
    if (!record) throw Error("Missing reference evaluation.");
    const evidence = JSON.parse(String(record.record));
    await save("screen", evidence);
    if (evidence.issue || digest !== evidence.digest)
      throw Error(evidence.issue ?? "Changed evaluator");
  }
  console.log("Completed study");
} finally {
  stop.abort();
  await sampling;
  await save("report", {
    version,
    qualified: false,
    stages,
    stillAttempts: jobs.size,
    elapsedMs: Date.now() - started,
    ...stats,
  });
}
