import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import path from "node:path";
import { observe, type Probe, observeImages } from "./event-review.ts";
import { screen, panorama, vessel, type Evidence } from "./temporal.ts";
import { aspect, corroborate, pairedVersion } from "./motion-pair.ts";
import { eventOrder } from "./motion-decision.ts";
import { landmarks, measureMotion } from "./relative-motion.ts";
import { encode, readRasters } from "./motion-study.ts";
import {
  observations,
  isolatedVersion,
  type Planned,
  type Kind,
} from "./isolated-plan.ts";
import { monitor, source } from "./motion-memory.ts";
import { hash } from "./isolated-render.ts";
import { broadside, diagnose } from "./broadside.ts";

// Place the sail or subtle hull between extension and contact, followed by
// the clear ship after contact. Unknown answers cannot establish order.
export function hullControl(evidence: Evidence[]) {
  screen(evidence);
  if (
    evidence.length !== 3 ||
    evidence.some(
      (e, i) => e.question !== "ship" || e.frame !== i * 12 || e.value === null,
    )
  )
    return false;
  const [sail, subtle, clear] = evidence;
  const sequence = (early: Evidence) =>
    eventOrder(0, 24, 48, 96, early.value ? 72 : 120);
  return (
    clear.value === true &&
    sequence(sail) === "pass" &&
    sequence(subtle) === "fail"
  );
}

// Untouched order controls: one small dark hull beneath the sail in a
// previously unseen sky. Only run once the held-out six shots passed.
async function validateOrder(folder: string, digest: string) {
  const pictures = new Map<number, string>();
  for (const width of [0, 26, 78]) {
    const rgb = Buffer.alloc(512 * 288 * 3);
    for (let y = 0; y < 288; y++)
      for (let x = 0; x < 512; x++) {
        const u = x - 330,
          v = y - 148,
          scale = (width || 26) / 26;
        const sail =
          v < -2 * scale &&
          v > -26 * scale &&
          u >= 0 &&
          u <= 0.7 * (v + 26 * scale);
        const hull =
          width &&
          v >= -2 * scale &&
          v <= 3 * scale &&
          Math.abs(u - 4 * scale) <= width / 2 - 0.75 * (v + 2 * scale);
        const sky = 156 + y * 0.4;
        const color = hull
          ? [53, 34, 20]
          : sail
            ? [255, 251, 235]
            : y > 148
              ? [41, 96, 127]
              : [sky * 0.8, sky, 232];
        rgb.set(color, 3 * (y * 512 + x));
      }
    pictures.set(width, encode({ width: 512, height: 288, rgb }));
  }
  const samples = [0, 26, 78];
  const answers = await observeImages(
    samples.map((_, i) => ({ frame: i * 12, question: "ship" })),
    (frame) => pictures.get(samples[frame / 12]) ?? "",
  );
  const passed =
    !answers.issue &&
    answers.digest === digest &&
    hullControl(answers.evidence);
  await writeFile(
    path.join(folder, "hull-controls.json"),
    JSON.stringify({ samples, passed, ...answers }, null, 2),
    { flag: "wx" },
  );
  return passed;
}

const motion = (kind: Kind) => ["extend", "draw", "lift"].includes(kind);
export function schedule(kind: Kind) {
  const probes: Probe[] = observations.horizon.flatMap(panorama);
  if (motion(kind)) {
    for (const frame of observations.motion)
      probes.push(
        { frame, question: "instrument" },
        { frame, question: "low" },
      );
    if (kind === "lift" || kind === "draw")
      for (const offset of [0, 12])
        probes.push({
          question: kind,
          reference: 12 + offset,
          middle: 60 + offset,
          frame: 120 + offset,
        });
  }
  if (kind === "clue")
    for (const frame of observations.horizon)
      probes.push({ frame, question: "sail" }, { frame, question: "sighting" });
  return probes;
}
// Select one tracker for the whole trajectory. A second complete track
// can contradict a reading, but it cannot fill isolated missing landmarks.
export function reconcileTracks(
  samples: Evidence[],
  subset: {
    mark: ReturnType<typeof landmarks>;
    bands: {
      mark: NonNullable<ReturnType<typeof landmarks>>;
      span: number;
    } | null;
    aspect: number | null;
  }[],
) {
  const completeBands = subset.every((s) => s.bands);
  const insert = completeBands && subset.every((s) => !s.mark);
  const connected = subset.map((s) => s.mark);
  const bands = subset.map((s) => s.bands?.mark ?? null);
  const aspects = subset.map((s) => s.aspect);
  const spans = subset.map((s) => s.bands?.span ?? null);
  const marks = insert ? bands : connected;
  const measured = measureMotion(marks);
  const decision = corroborate(samples, marks, insert ? spans : aspects);
  let conflict = !!decision.silhouetteConflict;
  if (insert && aspects.every((a) => a !== null))
    conflict ||= !!corroborate(samples, bands, aspects).silhouetteConflict;
  if (completeBands && connected.every(Boolean)) {
    const other = measureMotion(bands);
    conflict ||=
      other.verdict !== measured.verdict ||
      other.rigid !== measured.rigid ||
      !!corroborate(samples, bands, spans).silhouetteConflict;
  }
  return {
    tracker: insert ? "dark bands" : "connected brass",
    conflict,
    measured,
    decision,
  };
}

export function jointChecks(
  evidence: Evidence[],
  images: ReturnType<typeof readRasters>,
) {
  const readings = images.map((image, i) => ({
    bands: broadside(image),
    mark: landmarks(image),
    aspect: aspect(image),
    frame: observations.motion[i],
  }));
  const triples = [];
  for (const step of [1, 2, 3]) {
    for (let i = 0; i + 2 * step < readings.length; i++) {
      const subset = [readings[i], readings[i + step], readings[i + 2 * step]];
      const samples = evidence
        .filter(
          (e) =>
            e.question === "instrument" &&
            subset.some((s) => s.frame === e.frame),
        )
        .sort((a, b) => a.frame - b.frame);
      const result = reconcileTracks(samples, subset);
      const low = subset.every((s) =>
        evidence.some(
          (e) =>
            e.question === "low" &&
            e.frame === s.frame &&
            e.value === true &&
            /\b(?:below|chest|waist|torso)\b/i.test(e.observation ?? ""),
        ),
      );
      triples.push({
        frames: subset.map((s) => s.frame),
        ...result,
        low,
      });
    }
  }
  return { readings, triples };
}
function repeated(frames: number[]) {
  return frames.find(
    (frame, i) => frames[i + 1] > frame && frames[i + 1] - frame <= 12,
  );
}
export function decide(
  kind: Kind,
  data: Evidence[],
  joints?: ReturnType<typeof jointChecks>,
) {
  const evidence = structuredClone(data);
  screen(evidence);
  const frames = observations.horizon;
  const eyes = evidence.filter((e) => e.question === "looking");
  const ships = frames.map((n) =>
    vessel(evidence.filter((e) => e.frame === n && e.question === "ship")),
  );
  const hull = repeated(ships.filter((f) => f.value).map((f) => f.frame));
  const contact = repeated(eyes.filter((f) => f.value).map((f) => f.frame));
  const sight = repeated(
    frames.filter((n) =>
      ["sail", "sighting"].every((q) =>
        evidence.some((e) => e.frame === n && e.question === q && e.value),
      ),
    ),
  );
  const triples = joints?.triples ?? [];
  const extended = triples.find(
    (t) => !t.conflict && t.decision.verdict === "pass" && t.low,
  );
  const rigid = triples.find(
    (t) =>
      t.decision.verdict === "fail" &&
      t.measured.rigid &&
      t.low &&
      t.frames[2] - t.frames[0] >= 48,
  );
  const conflict = triples.some(
    (t) => t.conflict || (t.decision.verdict === "fail" && !t.measured.rigid),
  );
  const issues: string[] = [];
  const unknown: string[] = [];
  if (kind === "ship") {
    if (hull === undefined) unknown.push("No corroborated distinct vessel.");
  } else {
    if (hull !== undefined) issues.push("Distinct hull before the reveal.");
    else if (ships.some((f) => f.value !== false))
      unknown.push("Horizon not demonstrably clear.");
  }
  if (kind === "clue" && sight === undefined)
    unknown.push("Clue and sightline unresolved.");
  if (kind === "contact") {
    if (
      contact === undefined ||
      contact < 72 ||
      eyes.some((e) => e.frame < 72 && e.value !== false)
    )
      unknown.push("Contact after the lift unconfirmed.");
  } else if (kind !== "ship" && eyes.some((e) => e.value !== false)) {
    if (contact !== undefined) issues.push("Early contact.");
    else unknown.push("Cannot exclude early contact.");
  }
  if (motion(kind)) {
    if (conflict) unknown.push("Inconsistent movement.");
    if (kind === "extend") {
      if (!extended) unknown.push("No measurable extension below the face.");
    } else {
      const displacement = evidence.filter((e) => e.question === kind);
      if (
        !rigid ||
        displacement.length !== 2 ||
        displacement.some((e) => !e.value) ||
        triples.some((t) => t.decision.verdict === "pass")
      )
        unknown.push("Rigid motion and displacement not both established.");
    }
  }
  return {
    kind,
    issues,
    unknown,
    sight,
    hull,
    contact,
    extension: extended?.frames,
    stable: rigid?.frames,
    verdict: issues.length ? "fail" : unknown.length ? "inconclusive" : "pass",
  };
}

export async function evaluate(
  folder: string,
  backend: string,
  planned: Planned[],
  digest: string,
) {
  const stats = { memorySource: source(), samples: 0, peakVramBytes: 0 };
  const controller = new AbortController();
  const sampling = monitor(backend, stats, controller.signal);
  const start = Date.now();
  let renderMs = 0,
    generatedSeconds = 0,
    peakRenderBytes = 0;
  const results: ReturnType<typeof decide>[] = [];
  let independentControls = false;
  try {
    for (const shot of planned) {
      const file = path.join(folder, shot.kind);
      const record = JSON.parse(await readFile(`${file}.json`, "utf8"));
      if (
        !isDeepStrictEqual(record.shot, shot) ||
        record.sha256 !== hash(await readFile(`${file}.mp4`))
      )
        throw Error("Source mismatch.");
      renderMs += record.elapsedMs;
      generatedSeconds += record.generatedSeconds;
      peakRenderBytes = Math.max(peakRenderBytes, record.peakVramBytes);
      const seen = await observe(`${file}.mp4`, schedule(shot.kind));
      if (seen.issue || seen.digest !== digest)
        throw Error(seen.issue ?? "Model changed.");
      const images = motion(shot.kind)
        ? readRasters(
            `${file}.mp4`,
            observations.motion,
            shot.width,
            shot.height,
          )
        : undefined;
      const joints = images ? jointChecks(seen.evidence, images) : undefined;
      const result = decide(shot.kind, seen.evidence, joints);
      results.push(result);
      await writeFile(
        `${file}-score.json`,
        JSON.stringify(
          {
            version: isolatedVersion,
            pairedVersion,
            source: record.sha256,
            result,
            joints,
            ...seen,
          },
          null,
          2,
        ),
        { flag: "wx" },
      );
      if (
        images &&
        (shot.phase === "development" || shot.phase === "framing")
      ) {
        // Keep the raw pixel candidates separate from corroborated decisions.
        await writeFile(
          `${file}-diagnostic.json`,
          JSON.stringify(
            {
              version: "broadside@1",
              source: record.sha256,
              qualified: false,
              ...diagnose(images, observations.motion),
            },
            null,
            2,
          ),
          { flag: "wx" },
        );
      }
      console.log(shot.kind, result.verdict, result.issues, result.unknown);
    }
    if (planned[0].phase === "holdout" && stageDecision(results).passed)
      independentControls = await validateOrder(folder, digest);
  } finally {
    controller.abort();
    await sampling;
  }
  if (!stats.samples) throw Error("Missing evaluation readings.");
  const { order, passed, extension } = stageDecision(results);
  const summary = {
    phase: planned[0].phase,
    shots: planned.length,
    results,
    renderMs,
    generatedSeconds,
    peakRenderBytes,
    evaluationMs: Date.now() - start,
    ...stats,
    order,
    passed,
    retryFraming: planned[0].phase === "development" && !extension,
    independentControls,
  };
  await writeFile(
    path.join(folder, "scores.json"),
    JSON.stringify(summary, null, 2),
    { flag: "wx" },
  );
  return summary;
}

export function stageDecision(results: ReturnType<typeof decide>[]) {
  const get = (kind: Kind) => results.find((r) => r.kind === kind);
  const sight = get("clue")?.sight,
    extension = get("extend")?.extension,
    eye = get("contact")?.contact,
    hull = get("ship")?.hull;
  const cut = observations.frames;
  const order =
    sight !== undefined && extension && eye !== undefined && hull !== undefined
      ? eventOrder(
          sight,
          cut + extension[0],
          cut + extension[2],
          cut * 2 + eye,
          cut * 3 + hull,
        )
      : "inconclusive";
  const passed =
    results.length === 6 &&
    new Set(results.map((r) => r.kind)).size === 6 &&
    results.every((r) => r.verdict === "pass") &&
    order === "pass";
  return { order, passed, extension };
}
