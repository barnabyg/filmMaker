import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Verdict } from "../shared/review-score.ts";
import { pirateShots } from "./pirate-shots.ts";
import { visualVersion } from "../shared/visual-review.ts";
import { savedPirate } from "./saved-footage.ts";
import { soundEvents } from "./event-sound.ts";
import { observe } from "./event-review.ts";
import { pirateVersion, timelineProbes, assessTimeline } from "./temporal.ts";
import { sample } from "./h3-protocol.ts";

const [, , dir, pass, replay] = process.argv;
if (!dir || (pass !== "draft" && pass !== "final"))
  throw Error("Expected a study and pass.");
const start = Date.now();
const output = replay ?? dir;
if (replay) await mkdir(replay);
const source = await savedPirate(dir, pass);
const { cut, file, reference, sha256, portraitHashes } = source;
const shots = pirateShots(source);
const probes = timelineProbes(shots, reference);
const stats = { samples: 0, peakVramBytes: 0 };
const controller = new AbortController();
const backend = process.env.COMFYUI_URL;
if (!backend || !/^http:\/\/127\.0\.0\.1:\d+$/.test(backend))
  throw Error("Expected a loopback generator.");
const sampling = sample(backend, stats, controller.signal);
try {
  const picture = await observe(file, probes);
  const { events, changes, earlyFrames, failedFrames } = assessTimeline(
    shots,
    picture.evidence,
  );
  const { assessVisual } = await import("../server/visual-review.ts");
  const { shots: framesByShot, ...plan } = await assessVisual(cut, file);
  const audio = await soundEvents(cut, file, false);
  const complete = Boolean(
    picture.digest &&
      !picture.issue &&
      !plan.issue &&
      picture.digest === plan.digest,
  );
  const checks: Record<string, Verdict> = {
    coverage: complete ? "pass" : "inconclusive",
    ...Object.fromEntries(
      Object.entries(events).map(([k, e]) => [k, e.verdict]),
    ),
    plan: plan.score.verdict,
    sound: audio.critical,
  };
  const failed = Object.keys(checks).filter((k) => checks[k] === "fail");
  const unresolved = Object.keys(checks).filter(
    (k) => checks[k] !== "pass" && checks[k] !== "fail",
  );
  const verdict = failed.length
    ? "fail"
    : unresolved.length
      ? "inconclusive"
      : "pass";
  const report = {
    version: pirateVersion,
    changes,
    earlyFrames,
    failedFrames,
    picture: visualVersion,
    eventsVersion: "events@4",
    evidenceRules: "evidence@4",
    hullRule: "hull@4",
    pass,
    cutId: cut.id,
    sha256,
    portraitHashes,
    shots,
    ...picture,
    complete,
    plan: {
      ...plan,
      sampledFrames: framesByShot.map((frames) => frames.map((f) => f.frame)),
    },
    events,
    audio,
    failed,
    unresolved,
    verdict,
    ...stats,
    evaluationMs: Date.now() - start,
  };
  await writeFile(
    path.join(output, `${pass}-score.json`),
    JSON.stringify(report, null, 2),
    { flag: "wx" },
  );
  if (!replay && verdict === "inconclusive" && complete) {
    const review = {
      cutId: cut.id,
      sha256,
      reviewSeconds: null,
      events: Object.fromEntries(
        unresolved.map((k) => [
          k,
          { seconds: null, observation: "", confirmed: false },
        ]),
      ),
    };
    await writeFile(
      path.join(dir, `${pass}-exceptions.json`),
      JSON.stringify(review, null, 2),
      { flag: "wx" },
    );
  }
} finally {
  controller.abort();
  await sampling;
}
