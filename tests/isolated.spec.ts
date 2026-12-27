import { landmarks } from "../qualification/relative-motion.ts";
import { aspect } from "../qualification/motion-pair.ts";
import { diagnose } from "../qualification/broadside.ts";
import { test, expect } from "@playwright/test";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { startGenerator } from "./generator.ts";
import { h3Clip } from "./footage.ts";
import { generate } from "../qualification/isolated-render.ts";
import {
  decide,
  hullControl,
  stageDecision,
  jointChecks,
  reconcileTracks,
  schedule,
} from "../qualification/isolated-score.ts";
import { instrument, protocol } from "../qualification/motion-controls.ts";
import type { Evidence } from "../qualification/temporal.ts";
import {
  observations,
  shotsFor,
  type Kind,
} from "../qualification/isolated-plan.ts";

function controlled(kind: Kind) {
  return schedule(kind).map(({ frame, question, region }): Evidence => {
    const answer =
      question === "ship"
        ? kind === "ship"
        : question === "looking"
          ? kind === "contact" && frame >= 72
          : true;
    const observation =
      question === "ship"
        ? answer
          ? "A ship with a clear hull and sail."
          : "Open water."
        : question === "looking"
          ? answer
            ? "Telescope pressed against the eye."
            : "No telescope at the eye."
          : question === "low"
            ? "Below the face at chest height."
            : question === "instrument"
              ? "One brass tube and two transverse dark bands."
              : "Visible sail ahead along the gaze.";
    return {
      question,
      frame,
      seconds: frame / 24,
      observation,
      region,
      value: answer,
      answer: answer ? "yes" : "no",
      middle: undefined,
      flag: undefined,
      unchanged: undefined,
      comparedTo: undefined,
      referenceSha256: undefined,
    };
  });
}
test("sail and ship are separate observations and a contradictory crop blocks the clue", () => {
  const clue = controlled("clue");
  expect(decide("clue", clue).verdict).toBe("pass");
  const hull = controlled("ship");
  expect(decide("ship", hull).verdict).toBe("pass");
  expect(decide("clue", hull).verdict).toBe("fail");
  const crop = hull.find((e) => e.question === "ship" && e.region === "right");
  expect(crop).toBeDefined();
  if (crop)
    expect(decide("clue", [...clue, crop]).verdict).toBe("inconclusive");
  expect(decide("contact", controlled("contact")).verdict).toBe("pass");
  expect(decide("contact", clue).verdict).toBe("inconclusive");
});
test("a subtle early vessel must be detected independently of the clear reveal", () => {
  const still = (kind: Kind, frame: number) =>
    controlled(kind).find(
      (e) => e.frame === frame && !e.region && e.question === "ship",
    );
  const sail = still("clue", 0),
    subtle = still("ship", 12),
    clear = still("ship", 24);
  if (!sail || !subtle || !clear) throw Error("Missing view.");
  expect(hullControl([sail, subtle, clear])).toBe(true);
  expect(hullControl([sail, { ...subtle, value: null }, clear])).toBe(false);
  expect(hullControl([sail, { ...subtle, value: false }, clear])).toBe(false);
  expect(hullControl([sail, clear])).toBe(false);
});
test("all six unique results must pass even when the planned edit is ordered", () => {
  const results = shotsFor("development").map(({ kind }) => ({
    ...decide(kind, controlled(kind)),
    extension: kind === "extend" ? [12, 36, 60] : undefined,
    verdict: "pass",
  }));
  expect(stageDecision(results).passed).toBe(true);
  expect(
    stageDecision([results[0], ...results.slice(2), results[2]]).passed,
  ).toBe(false);
  results[1].verdict = "inconclusive";
  expect(stageDecision(results)).toMatchObject({
    order: "pass",
    passed: false,
  });
});
test("a rigid tube cannot pass the extension test even with positive object identification", () => {
  const evidence = controlled("extend");
  const inputs = protocol("development", true);
  const assess = (kind: string) => {
    const views = inputs.find((c) => c.kind === kind)?.views;
    if (!views) throw Error("Missing controls.");
    const images = observations.motion.map((_, i) =>
      instrument(views[Math.min(2, Math.floor(i / 3))]),
    );
    const result = jointChecks(evidence, images);
    return decide("extend", evidence, result);
  };
  expect(assess("extension").verdict).toBe("pass");
  expect(assess("lifting").verdict).toBe("inconclusive");
  expect(assess("zoom").verdict).toBe("inconclusive");
});
test("dark bands separate brass sections in the diagnostic without promoting a hand occlusion", () => {
  function insert(gap: number, occluded = false, shift = 0) {
    const rgb = Buffer.alloc(512 * 288 * 3);
    for (let y = 125; y < 163; y++)
      for (let x = 0; x < 512; x++) {
        const offset = Math.abs(x - 256 - shift);
        if (offset >= gap / 2 + 76) continue;
        const ring = Math.abs(offset - gap / 2) < 7;
        const color = ring
          ? occluded
            ? [193, 135, 113]
            : [19, 26, 34]
          : [207, 174, 76];
        rgb.set(color, (y * 512 + x) * 3);
      }
    return { width: 512, height: 288, rgb };
  }
  const frames = [12, 48, 84];
  const evidence = controlled("extend");
  const inserts = observations.motion.map((_, i) => insert(70 + i * 11));
  const check = (images: typeof inserts) =>
    decide("extend", evidence, jointChecks(evidence, images));
  expect(check(inserts).verdict).toBe("pass");
  expect(
    check(observations.motion.map((_, i) => insert(70, false, i * 4))).verdict,
  ).toBe("inconclusive");
  expect(
    check(observations.motion.map((_, i) => insert(70 + i * 11, true))).verdict,
  ).toBe("inconclusive");
  for (const e of evidence) if (e.question === "instrument") e.value = null;
  expect(check(inserts).verdict).toBe("inconclusive");
  expect(
    diagnose([insert(70), insert(130), insert(180)], frames).candidates,
  ).toEqual([frames]);
  expect(
    diagnose([insert(70), insert(130, true), insert(180)], frames).candidates,
  ).toEqual([]);
  expect(
    diagnose([insert(70), insert(70, false, 30), insert(70, false, 60)], frames)
      .candidates,
  ).toEqual([]);
});
test("isolated development uses six versioned test takes and changes only framing on retry", async () => {
  const info = test.info();
  test.setTimeout(240000);
  const dir = info.outputPath("development");
  await mkdir(dir, { recursive: true });
  const generator = await startGenerator(info.outputPath("backend"));
  try {
    generator.faults.unavailableQueue = true;
    const planned = shotsFor("development");
    expect(planned).toHaveLength(6);
    const clip = await h3Clip(
      info.outputPath("motion.mp4"),
      "512x288",
      "motion",
    );
    for (let i = 1; i <= 6; i++) generator.outputOverrides.set(i, clip);
    await generate(dir, generator.url, planned, {
      Character: await readFile("examples/cyclist/rider.jpg"),
      Setting: await readFile("examples/cyclist/signal-box.jpg"),
    });
    const [retry] = shotsFor("framing");
    expect({
      ...retry,
      phase: "development",
      prompt: retry.prompt.replace("four fifths", "two thirds"),
    }).toEqual(planned[0]);
    expect(generator.submissions).toHaveLength(6);
    for (const [i, shot] of planned.entries()) {
      const record = JSON.parse(
        await readFile(path.join(dir, `${shot.kind}.json`), "utf8"),
      );
      expect(record.shot).toEqual(shot);
      expect(record.generatedSeconds).toBe(10.125);
      expect(record.graph["129"].inputs.noise_seed).toBe(103001 + i);
      expect(record.graph["139"]).toBeUndefined();
    }
  } finally {
    await generator.stop();
  }
});

test("a conflicting dark-band trajectory vetoes a connected-brass extension", () => {
  const samples = controlled("extend")
    .filter((e) => e.question === "instrument")
    .slice(0, 3);
  const frames = protocol("development", true)[0].views.map(instrument);
  const fixed = landmarks(frames[0]);
  if (!fixed) throw Error("Missing controlled landmarks");
  const both = frames.map((frame) => ({
    mark: landmarks(frame),
    aspect: aspect(frame),
    bands: { mark: fixed, span: 5 },
  }));
  expect(reconcileTracks(samples, both).conflict).toBe(true);
  expect(
    reconcileTracks(
      samples,
      both.map((s) => ({ ...s, bands: null })),
    ).conflict,
  ).toBe(false);
});
