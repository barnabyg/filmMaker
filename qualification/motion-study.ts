import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { count, type Result } from "./control-counts.ts";
import { observeImages, type Probe } from "./event-review.ts";
import { screen, sequence, type Evidence } from "./temporal.ts";
import { monitor, source as memorySource } from "./motion-memory.ts";
import { groups, protocol, instrument, type Group } from "./motion-controls.ts";
import {
  measureMotion,
  landmarks,
  limits,
  motionVersion,
  type Raster,
} from "./relative-motion.ts";
import { combine, replay, eventOrder } from "./motion-decision.ts";
import {
  aspect,
  corroborate,
  pairedVersion,
  silhouetteLimits,
} from "./motion-pair.ts";

export function encode({ width, height, rgb }: Raster) {
  return execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "rawvideo",
      "-s",
      `${width}x${height}`,
      "-pix_fmt",
      "rgb24",
      "-i",
      "pipe:0",
      "-frames:v",
      "1",
      "-f",
      "image2pipe",
      "-c:v",
      "mjpeg",
      "-q:v",
      "4",
      "pipe:1",
    ],
    { input: rgb, windowsHide: true, timeout: 60000 },
  ).toString("base64");
}

function track(
  file: string,
  evidence: Evidence[],
  width: number,
  height: number,
) {
  const frames = [
    ...new Set(
      evidence.flatMap((e) =>
        e.question === "sections" &&
        e.middle !== undefined &&
        typeof e.comparedTo === "number"
          ? [e.comparedTo, e.middle, e.frame]
          : [],
      ),
    ),
  ].sort((a, b) => a - b);
  return new Map(
    readRasters(file, frames, width, height).map((frame, i) => [
      frames[i],
      landmarks(frame),
    ]),
  );
}

export function readRasters(
  file: string,
  frames: number[],
  width: number,
  height: number,
): Raster[] {
  const size = width * height * 3;
  const filter = `select=${frames.map((n) => `eq(n\\,${n})`).join("+")}`;
  const pixels = execFileSync(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      "-i",
      file,
      "-map",
      "0:v:0",
      "-vf",
      filter,
      "-fps_mode",
      "passthrough",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "pipe:1",
    ],
    {
      windowsHide: true,
      timeout: 180000,
      maxBuffer: (frames.length + 1) * size,
    },
  );
  if (pixels.length !== frames.length * size)
    throw Error("Missing tracking frames.");
  return frames.map((_, i) => ({
    width,
    height,
    rgb: pixels.subarray(i * size, (i + 1) * size),
  }));
}

async function controls(group: Group, digest: string, paired = false) {
  const start = Date.now();
  const inputs = protocol(group, paired);
  const pictures = new Map<number, string>();
  const probes: Probe[] = [];
  const candidates = inputs.map(({ kind, frames, views, expected }, i) => {
    const images = views.map(instrument);
    const offset = i * 24;
    const timeline = frames.map((n) => n + offset);
    for (const [j, n] of timeline.entries()) pictures.set(n, encode(images[j]));
    const [a, m, b] = timeline;
    if (paired)
      for (const frame of timeline)
        probes.push({ question: "instrument", frame });
    else
      probes.push(...sequence(a, m, b), {
        question: "sections",
        reference: a,
        middle: m,
        frame: b,
      });
    const marks = images.map(landmarks);
    return {
      category: kind,
      expected,
      frames: timeline,
      marks,
      aspects: paired ? images.map(aspect) : [],
      geometry: measureMotion(marks),
    };
  });
  const measurementMs = Date.now() - start;
  const vision = await observeImages(probes, (n) => {
    const frame = pictures.get(n);
    if (!frame) throw Error("Missing instrument view.");
    return frame;
  });
  if (vision.issue || vision.digest !== digest)
    throw Error(vision.issue || "Control model changed.");
  const cases = candidates.map((candidate) => {
    const samples = vision.evidence.filter((e) =>
      paired
        ? candidate.frames.includes(e.frame)
        : e.frame === candidate.frames[2],
    );
    screen(samples);
    const decision = paired
      ? corroborate(samples, candidate.marks, candidate.aspects)
      : combine(samples, candidate.marks);
    return {
      ...candidate,
      samples,
      actual: decision.verdict,
      reason: decision.reason,
    };
  });
  const [a, , b] = inputs[0].frames;
  const times = [0, a + 4, b + 4, b + 10, b + 18];
  const order = [
    times,
    [times[1], times[0], ...times.slice(2)],
    [0, a + 4, b + 4, b + 1, b + 18],
    [0, a + 4, b + 4, b + 10, b + 7],
  ].map((frames, i): Result & { frames: number[] } => {
    const [clue, start, end, eye, ship] = frames;
    return {
      category: ["ordered", "late clue", "early contact", "early hull"][i],
      expected: i === 0 ? "pass" : "fail",
      frames,
      actual: eventOrder(clue, start, end, eye, ship),
    };
  });
  const totals = count([...cases, ...order]);
  return {
    group,
    measurementMs,
    evaluationMs: Date.now() - start,
    cases,
    order,
    geometry: count(cases.map((c) => ({ ...c, actual: c.geometry.verdict }))),
    totals: {
      ...totals,
      unresolvedPositive: totals.unresolved - totals.unresolvedCritical,
    },
  };
}

export async function study(output: string, backend: string) {
  const { savedPirate } = await import("./saved-footage.ts");
  const save = (file: string, value: unknown) =>
    writeFile(
      path.join(output, `${file}.json`),
      JSON.stringify(value, null, 2),
      { flag: "wx" },
    );
  const reports = [];
  let digest = "";
  for (const id of ["1798318597505", "1798320946795", "1798377561932"]) {
    const raw = JSON.parse(
      await readFile(path.join(output, `${id}.json`), "utf8"),
    );
    const source = await savedPirate(path.resolve("projects/pirate", id));
    digest ||= raw.digest;
    if (
      raw.version !== "motion-probes@1" ||
      !digest ||
      digest !== raw.digest ||
      source.sha256 !== raw.sha256 ||
      raw.issue
    )
      throw Error("Invalid evidence.");
    const start = Date.now();
    const marks = track(
      source.file,
      raw.evidence,
      source.cut.settings.width,
      source.cut.settings.height,
    );
    const trackingMs = Date.now() - start;
    const verdict = replay(raw.shots, raw.evidence, marks);
    const summary = {
      id,
      sha256: source.sha256,
      trackingMs,
      memorySource: raw.memorySource ?? "generator",
      peakVramBytes: raw.peakVramBytes,
      evaluationMs: raw.evaluationMs + Date.now() - start,
      measuredFrames: marks.size,
      usableFrames: [...marks.values()].filter(Boolean).length,
      order: verdict.order,
      events: verdict.events,
    };
    reports.push(summary);
    await save(`${id}-review`, {
      version: motionVersion,
      digest,
      ...summary,
      marks: Object.fromEntries(marks),
      ...verdict,
      qualified: false,
    });
    console.log(
      id,
      summary.usableFrames,
      summary.measuredFrames,
      summary.order,
    );
  }
  // Seal thresholds, independent inputs and answer keys before validation.
  await save("protocol", {
    version: motionVersion,
    digest,
    limits,
    development: protocol("development"),
    holdout: protocol("holdout"),
    fps: 24,
  });
  const results = [];
  for (const group of groups) {
    const stats = {
      memorySource: memorySource(),
      samples: 0,
      peakVramBytes: 0,
    };
    const controller = new AbortController();
    const sampling = monitor(backend, stats, controller.signal);
    try {
      const report = await controls(group, digest);
      if (!stats.samples) throw Error("Missing memory readings.");
      await save(group, {
        version: motionVersion,
        digest,
        ...report,
        ...stats,
      });
      const { totals, geometry, evaluationMs, measurementMs } = report;
      results.push({
        group,
        totals,
        geometry,
        evaluationMs,
        measurementMs,
        ...stats,
      });
      console.log(group, totals);
    } finally {
      controller.abort();
      await sampling;
    }
  }
  const controlsPassed = results.every(
    ({ totals }) =>
      !totals.falseAlarms && !totals.missedCritical && !totals.unresolved,
  );
  await save("motion", {
    version: motionVersion,
    digest,
    reports,
    results,
    controlsPassed,
    qualified: false,
  });
  console.log(
    "Controls passed",
    controlsPassed,
    ". Diagnostic only. No promotion.",
  );
  await pairedStudy(output, backend, digest);
}

export async function pairedStudy(
  output: string,
  backend: string,
  digest: string,
) {
  const save = (name: string, value: unknown) =>
    writeFile(
      path.join(output, `paired-${name}.json`),
      JSON.stringify(value, null, 2),
      { flag: "wx" },
    );
  await save("protocol", {
    version: pairedVersion,
    digest,
    limits,
    silhouetteLimits,
    development: protocol("development", true),
    holdout: protocol("holdout", true),
    fps: 24,
  });
  for (const group of groups) {
    const stats = {
      samples: 0,
      peakVramBytes: 0,
      memorySource: memorySource(),
    };
    const controller = new AbortController();
    const sampling = monitor(backend, stats, controller.signal);
    try {
      const report = await controls(group, digest, true);
      if (!stats.samples) throw Error("Missing memory readings.");
      const { totals } = report;
      const passed =
        !totals.falseAlarms && !totals.missedCritical && !totals.unresolved;
      await save(group, {
        version: pairedVersion,
        digest,
        ...report,
        ...stats,
        passed,
        qualified: false,
      });
      console.log(pairedVersion, group, totals);
      if (!passed) break;
    } finally {
      controller.abort();
      await sampling;
    }
  }
}
