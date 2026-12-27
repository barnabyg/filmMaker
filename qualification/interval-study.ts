import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import {
  matches,
  type IntervalScan,
  cutProblems,
  selectInterval,
  type ActionGoal,
} from "../shared/intervals.ts";
import { cutTimeline, type Cut } from "../shared/film.ts";
import { monitor } from "./motion-memory.ts";
import { assessAudio } from "../server/audio-evaluation.ts";
import { inspectMedia } from "../server/media.ts";
import { scanActions } from "../server/interval-scan.ts";
import { assessVisual } from "../server/visual-review.ts";
import { checkTiming } from "../server/sound-plan.ts";
import { checkContinuity } from "../shared/continuity.ts";
import { identityProbes } from "../server/identity-review.ts";
import { inspectIdentities } from "../server/local-vision.ts";
const root = path.resolve("projects/courier/1798398475266");
const backend = process.env.COMFYUI_URL;
if (
  backend !== "http://127.0.0.1:8189" ||
  !process.env.FILMMAKER_LIBRARY ||
  process.argv[2] !== "Intervals"
)
  throw Error("Use the interval study launcher.");
const dir = path.dirname(process.env.FILMMAKER_LIBRARY);
await mkdir(dir, { recursive: true });
console.log("Study", dir);
const save = (name: string, data: unknown) =>
  writeFile(path.join(dir, `${name}.json`), JSON.stringify(data, null, 2), {
    flag: "wx",
  });
const hash = async (file: string) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
const files = [
  [
    "draft.json",
    "a9048d98757dbe5902c0ffa4bfdcf3e9c7fa6d323b4f86213b05eabd39611b8e",
  ],
  [
    "draft.mp4",
    "34faee862f87c5e063139fe66f874e69663eac002b18a1f5725b86bf92c391b7",
  ],
  [
    "The Red Box - recut.mp4",
    "a17bb13a3102e4a83850a37a04efaeebc6f574c85979701fca4e51c6fe628296",
  ],
];
const { cut }: { cut: Cut } = JSON.parse(
  await readFile(path.join(root, "draft.json"), "utf8"),
);
const sources = cut.takeIds.map(
  (id) => `library/${cut.projectId}/takes/${id}.mp4`,
);
const hashes = [
  "6b419e09593559e262c1a0f709c65cfc15a6c2cdb11efedc0b7d21221aec18d3",
  "caf832bd1c36fcd5d12a8aa090687ff751ba559d19fb5d99a6859fe2baf8a6de",
  "b4f5f6caabdf19c8315285b1ba4342a39ef51e7987659e24fe1cccd53e1f4837",
  "24953c43a3e550167e82c7e3719cbb6936d19a187956bcf3c1125311c78989e9",
];
files.push(...sources.map((file, i) => [file, hashes[i]]));
for (const [file, expected] of files)
  if ((await hash(path.join(root, file))) !== expected)
    throw Error("Courier archive changed.");

// Predeclare visible alternatives for historical shots. The original plan
// combined two actions. Never infer their actual times from that plan.
const goals: ActionGoal[][] = [
  [{ action: "courier in dark jacket presents closed red box", change: false }],
  [
    {
      action: "box transfer",
      change: true,
      stages: [
        "apron wearer reaching for a box still held by black sleeve",
        "both people touching the box together",
        "apron wearer holding box alone, black sleeve released",
      ],
    },
    {
      action: "courier exit",
      change: true,
      stages: [
        "black sleeve at counter handing over box",
        "dark jacket moving away, partially in view after releasing box",
        "dark jacket completely absent, only apron wearer remains",
      ],
    },
  ],
  [
    {
      action: "lid opening",
      change: true,
      stages: ["lid shut", "lid partly raised", "lid fully raised"],
    },
  ],
  [
    {
      action:
        "an unobstructed close view of the pocket watch face inside an open red box",
      change: false,
    },
  ],
];
const hidden = (i: number) =>
  i < 3 ? "a pocket watch inside the red box" : undefined;
// Same historical design brief as #105. Keep these probes separate
// from the archived storyboard and its original picture score.
const prop = (attribute: string, start: string) => ({
  subject: "Red box",
  attribute,
  start,
  end: start,
  change: "",
  reason: "",
  identity: attribute === "prop identity",
});
const states = checkContinuity(cut.board.shots).map(({ conditions }, i) => ({
  conditions: [
    prop(
      "prop identity",
      "rectangular red lacquer box with a single brass clasp",
    ),
    ...conditions.filter((f) => f.subject === "Red box"),
    ...(i === 3 ? [prop("lining", "dark blue velvet")] : []),
  ],
}));
const version = "interval-study@3";
const code = [
  "server/interval-scan.ts",
  "shared/intervals.ts",
  "server/audio-evaluation.ts",
  "server/visual-review.ts",
  "server/local-vision.ts",
  "server/identity-review.ts",
  "server/sound-plan.ts",
  "qualification/interval-study.ts",
];
const edited = [0, 24, 0, 120];
await save("plan", {
  version,
  files,
  goals,
  states,
  edited,
  original: [0, 0, 0, 0],
  fps: 24,
  frames: 480,
  conceal: goals.map((_, i) => hidden(i)),
  code: Object.fromEntries(
    await Promise.all(code.map(async (f) => [f, await hash(f)])),
  ),
});
const start = Date.now();
const stop = new AbortController();
const stats = { peakVramBytes: 0, samples: 0 };
const sampling = monitor(backend, stats, stop.signal);
const stages: unknown[] = [];
const scans: IntervalScan[] = [];
let digest = "";
let complete = false;
let issue: string | undefined;
function verify(report: { digest?: string; issue?: string }) {
  if (!report.digest || (digest && digest !== report.digest) || report.issue)
    throw Error(report.issue ?? "Missing or changed evaluator.");
  digest = report.digest;
}
try {
  for (const [i, name] of sources.entries()) {
    const file = path.join(root, name);
    const begin = Date.now();
    const media = await inspectMedia(file);
    if (media.frames !== 243 || media.fps !== 24)
      throw Error("Unexpected source.");
    const shot = cut.board.shots[i];
    const [result, audio] = await Promise.all([
      scanActions(file, 24, 243, goals[i], hidden(i)),
      assessAudio(
        {
          ...cut,
          board: { ...cut.board, shots: [{ ...shot, duration: 243 / 24 }] },
        },
        file,
      ),
    ]);
    const { scan, report } = result;
    scans.push(scan);
    const stage = {
      name: `source-${i + 1}`,
      elapsedMs: Date.now() - begin,
      planned: shot.staging?.window,
      original: selectInterval(scan, 120, 0, true) ?? null,
      manual: selectInterval(scan, 120, edited[i], true) ?? null,
      best: selectInterval(scan, 120, 0) ?? null,
      actionOnly:
        selectInterval({ ...scan, conceal: undefined }, 120, 0) ?? null,
    };
    await save(stage.name, { ...stage, ...result, audio, media });
    stages.push(stage);
    console.log(stage.name, stage.elapsedMs);
    verify(report);
  }
  for (const [label, n, offsets] of [
    ["original", 1, [0, 0, 0, 0]],
    ["manual", 2, edited],
  ] as const) {
    const begin = Date.now();
    const file = path.join(root, files[n][0]);
    const candidate = structuredClone(cut);
    candidate.sourceOffsets = Object.fromEntries(
      candidate.board.shots.map((s, i) => [s.id, offsets[i]]),
    );
    const media = await inspectMedia(file);
    if (
      media.frames !== 480 ||
      media.fps !== 24 ||
      Math.abs(media.duration - 20) > 1 / 24 ||
      !media.streams.includes("audio")
    )
      throw Error("Invalid 20-second cut.");
    let plannedProblem = "";
    try {
      checkTiming(candidate.board, 24, candidate);
    } catch (e) {
      plannedProblem = (e as Error).message;
    }
    const actions = [];
    const problems: string[] = [];
    for (const [i, span] of cutTimeline(candidate).entries()) {
      const result = await scanActions(
        file,
        24,
        120,
        goals[i],
        hidden(i),
        span.startFrame,
      );
      await save(`${label}-${i + 1}`, result);
      verify(result.report);
      const action = selectInterval(result.scan, 120, 0, true);
      const original = selectInterval(scans[i], 120, span.sourceStart, true);
      actions.push(action ?? null);
      if (!original || !action)
        problems.push(`Shot ${i + 1} · missing ordered action or concealment.`);
      else if (!matches(original, action, 24))
        problems.push(`Shot ${i + 1} · source and assembly disagree.`);
    }
    const [picture, audio] = await Promise.all([
      assessVisual(candidate, file),
      assessAudio(candidate, file),
    ]);
    const identity = await inspectIdentities(
      identityProbes(states, picture.shots),
    );
    const stage = {
      name: label,
      problems: [
        ...cutProblems(candidate.takeIds.length, picture, audio.findings),
        ...(plannedProblem ? [plannedProblem] : []),
        ...problems,
        ...identity.findings
          .filter((f) => f.verdict !== "pass")
          .map((f) => `Shot ${f.shot} · ${f.attribute} ${f.verdict}`),
      ],
      identities: identity.findings.map(({ shot, attribute, verdict }) => ({
        shot,
        attribute,
        verdict,
      })),
      elapsedMs: Date.now() - begin,
      actions,
      plannedProblem,
      picture: picture.score,
      audio: audio.score,
      media,
    };
    await save(label, {
      ...stage,
      identity,
      picture: {
        ...picture,
        shots: picture.shots.map((s) => s.map((f) => f.frame)),
      },
      audio,
    });
    stages.push(stage);
    console.log(stage.name, stage.elapsedMs);
    verify(picture);
    verify(identity);
  }
  complete = true;
} catch (error) {
  issue = (error as Error).message;
  throw error;
} finally {
  stop.abort();
  await sampling;
  await save("report", {
    version,
    digest,
    stages,
    complete,
    issue,
    qualified: false,
    videoJobs: 0,
    elapsedMs: Date.now() - start,
    ...stats,
  });
}
