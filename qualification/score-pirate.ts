import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Verdict } from "../shared/review-score.ts";
import { cutTimeline } from "../shared/film.ts";
import { visualVersion } from "../shared/visual-review.ts";
import { savedPirate } from "./saved-footage.ts";
import { soundEvents } from "./event-sound.ts";
import {
  observe,
  pirateEvents,
  matchAll,
  event,
  type Probe,
  type Fact,
} from "./event-review.ts";
import { sample } from "./h3-protocol.ts";

const [, , dir, pass, replay] = process.argv;
if (!dir || (pass !== "draft" && pass !== "final"))
  throw Error("Expected a study and pass.");
const start = Date.now();
const output = replay ?? dir;
if (replay) await mkdir(replay);
const { cut, file, reference, sha256, takes, frames, portraitHashes } =
  await savedPirate(dir, pass);
const shots = cutTimeline(cut).map(({ startFrame, endFrame }, i) => {
  const take = takes.find((t) => t.id === cut.takeIds[i]);
  return {
    shot: i + 1,
    action: cut.board.shots[i].action,
    startFrame,
    endFrame: Math.min(frames, endFrame),
    takeId: take?.id,
    seed: take?.seed,
    portrait: take?.references?.find((r) => r.role === "Character")?.image
      .sha256,
  };
});
const probes: Probe[] = [];
let opening: number | undefined;
for (const { startFrame, endFrame, portrait } of shots) {
  const middle = Math.floor((startFrame + endFrame) / 2);
  if (portrait) {
    probes.push(
      { frame: middle, question: "visibleFace" },
      { frame: middle, question: "appearance", reference },
      { frame: middle, question: "traits", reference },
    );
    if (opening !== undefined)
      probes.push({
        frame: middle,
        question: "appearance",
        reference: opening,
      });
    opening ??= middle;
  }
  // Never infer extension from a cut between different viewpoints.
  let previous = startFrame;
  for (let frame = startFrame; frame < endFrame; frame += 12) {
    probes.push({ frame, question: "looking" }, { frame, question: "ship" });
    if (frame < frames / 2)
      probes.push({ frame, question: "wheel" }, { frame, question: "sail" });
    if (frame !== previous && portrait)
      probes.push({ frame, question: "extension", reference: previous });
    previous = frame;
  }
}

function clue(facts: Fact[]) {
  const first = (key: Fact["question"]) =>
    facts.find((f) => f.question === key && f.value);
  const wheel = first("wheel"),
    sail = first("sail"),
    extension = first("extension"),
    look = first("looking");
  if (
    wheel &&
    sail &&
    wheel.frame <= sail.frame &&
    extension &&
    sail.frame < extension.frame &&
    look &&
    sail.frame < look.frame
  )
    return event(
      "pass",
      sail,
      "Wheel and distant sail observed before extension and use.",
    );
  return event(
    "inconclusive",
    sail ?? wheel,
    "Cannot establish the captain at the wheel and an earlier distant sail.",
  );
}
const stats = { samples: 0, peakVramBytes: 0 };
const controller = new AbortController();
const backend = process.env.COMFYUI_URL;
if (!backend || !/^http:\/\/127\.0\.0\.1:\d+$/.test(backend))
  throw Error("Expected a loopback generator.");
const sampling = sample(backend, stats, controller.signal);
try {
  const picture = await observe(file, probes);
  const visible = new Set(
    picture.evidence
      .filter((f) => f.question === "visibleFace" && f.value)
      .map((f) => f.frame),
  );
  for (const sample of picture.evidence) {
    if (
      sample.question === "ship" &&
      sample.value &&
      /\b(?:hull (?:is )?(?:indistinct|obscured|hidden|unclear|not (?:visible|distinguishable))|no (?:visible )?hull|sail only)\b/i.test(
        sample.observation ?? "",
      )
    ) {
      sample.flag = "Observation does not establish a distinguishable hull";
      sample.value = null;
    }
    if (sample.question !== "appearance" && sample.question !== "traits")
      continue;
    if (
      !visible.has(sample.frame) ||
      (typeof sample.comparedTo === "number" && !visible.has(sample.comparedTo))
    ) {
      sample.flag ??= "Missing a clear face in the comparison";
      sample.value = null;
    }
  }
  const { assessVisual } = await import("../server/visual-review.ts");
  const { shots: framesByShot, ...plan } = await assessVisual(cut, file);
  const audio = await soundEvents(cut, file, false);
  const events = {
    ...pirateEvents(picture.evidence),
    traits: matchAll(picture.evidence.filter((f) => f.question === "traits")),
    clue: clue(picture.evidence),
  };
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
    version: "pirate@2",
    picture: visualVersion,
    eventsVersion: "events@3",
    evidenceRules: "evidence@2",
    hullRule: "hull@2",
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
