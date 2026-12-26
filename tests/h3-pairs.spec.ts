import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { capturePairs } from "../qualification/h3-pairs.ts";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

test("a stalled H3 fixture releases its studio library on the fixture deadline", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const dir = info.outputPath("run");
  generator.faults.holdFirst = true;
  try {
    await expect(
      capturePairs(page, generator.url, dir, undefined, 2000),
    ).rejects.toThrow(/timeout|timed out/i);
    expect(generator.submissions).toHaveLength(1);
    const reopened = await startStudio(
      path.join(dir, "library"),
      generator.url,
    );
    await reopened.stop();
  } finally {
    generator.releaseFirst();
    await generator.stop();
  }
});

test("H3 study retains a failed draft, renders every final and saves matched inputs and playable takes", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("backend"));
  try {
    generator.outputOverrides.set(1, Buffer.from("bad draft"));
    for (const [offset, size] of ["512x288", "1024x576"].entries()) {
      const file = info.outputPath(`${size}.mp4`);
      execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-f",
          "lavfi",
          "-i",
          `color=s=${size}:r=24:d=10.125`,
          "-f",
          "lavfi",
          "-i",
          "sine=duration=10.125",
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          file,
        ],
        { timeout: 60000 },
      );
      const clip = await readFile(file);
      for (let n = offset + 1; n <= 10; n += 2)
        if (n > 1) generator.outputOverrides.set(n, clip);
    }
    const dir = info.outputPath("run");
    await capturePairs(page, generator.url, dir, undefined, 20000);
    expect(generator.submissions).toHaveLength(10);
    const seeds = new Set();
    for (let i = 0; i < 10; i++) {
      const graph = generator.submissions[i];
      const draft = generator.submissions[i - (i % 2)];
      seeds.add(graph["129"].inputs.noise_seed);
      expect(graph["129"]).toEqual(draft["129"]);
      expect(graph["136"].inputs).toEqual({
        ...draft["136"].inputs,
        width: i % 2 ? 1024 : 512,
        height: i % 2 ? 576 : 288,
        length: 243,
      });
      expect(graph["130"].inputs.fps).toBe(24);
      for (const [slot, file] of ["rider.jpg", "signal-box.jpg"].entries()) {
        const [loader] = graph["136"].inputs[
          `ref_images.ref_image_${slot}`
        ] as string[];
        expect(
          generator.inputs
            .get(String(graph[loader].inputs.image))
            ?.equals(await readFile(`examples/cyclist/${file}`)),
        ).toBe(true);
      }
    }
    expect(seeds.size).toBe(5);
    const run = JSON.parse(await readFile(path.join(dir, "run.json"), "utf8"));
    const reviewPath = path.join(dir, "review.json");
    const review = JSON.parse(await readFile(reviewPath, "utf8"));
    expect(review.clips).toHaveLength(9);
    const report = () =>
      execFileSync(
        process.execPath,
        ["qualification/report-h3-pairs.ts", dir],
        { timeout: 30000, stdio: "pipe" },
      );
    expect(report).toThrow(/Score/);
    for (const clip of review.clips) {
      const i = run.attempts.findIndex(
        (a: { file: string }) => a.file === clip.file,
      );
      clip.reviewSeconds = 11;
      clip.observations = "Action finished at 4 s.";
      const usable = [3, 4, 6, 7].includes(i) ? "fail" : "pass";
      clip.scores = {
        identity: "pass",
        framing: "pass",
        motion: usable,
        direction: "pass",
        timing: "pass",
        sound: "pass",
        usability: usable,
      };
    }
    review.retries.push({
      shot: "prop",
      pass: "draft",
      renderSeconds: 20,
      reviewSeconds: 5,
    });
    await writeFile(reviewPath, JSON.stringify(review));
    report();
    const summary = JSON.parse(
      await readFile(path.join(dir, "report.json"), "utf8"),
    );
    expect(summary.counts).toEqual({
      "pass/pass": 1,
      "pass/fail": 1,
      "fail/pass": 1,
      "fail/fail": 1,
      inconclusive: 1,
    });
    expect(summary.pairs[1].changed).toContain("motion");
    expect(summary.measured.reviewSeconds).toEqual(99);
    expect(summary.measured.retrySeconds).toEqual(25);
    expect(summary.measured.failures).toHaveLength(1);
    expect(summary.estimated.lostUsableFinals).toEqual(1);
    const timed = structuredClone(run);
    for (const attempt of timed.attempts)
      attempt.elapsedMs = attempt.pass === "draft" ? 10000 : 100000;
    await writeFile(path.join(dir, "run.json"), JSON.stringify(timed));
    report();
    const costs = JSON.parse(
      await readFile(path.join(dir, "report.json"), "utf8"),
    );
    expect(costs.measured.totalSeconds).toBe(674);
    expect(costs.estimated.directSeconds).toBe(555);
    expect(costs.estimated.netSavingSeconds).toBe(103);
    expect(costs.estimated.netSavingWithoutLostFinalsSeconds).toBe(-8);
    expect(summary.recommendation).toContain("manual review");
    const changed = structuredClone(run);
    changed.attempts[3].graph["124"].inputs.steps = 5;
    await writeFile(path.join(dir, "run.json"), JSON.stringify(changed));
    expect(report).toThrow(/inputs/);
    expect(run.attempts).toHaveLength(10);
    expect(run.attempts[0].failure).toContain("decode");
    for (const [i, attempt] of run.attempts.entries()) {
      expect(attempt.graph).toEqual(generator.submissions[i]);
      expect(attempt.elapsedMs).toBeGreaterThan(0);
      expect(attempt.peakVramBytes).toBe(6144);
      if (i > 0) {
        expect(attempt.failure).toBeUndefined();
        expect(await readFile(path.join(dir, attempt.file))).toEqual(
          generator.outputOverrides.get(i + 1),
        );
      }
    }
  } finally {
    await generator.stop();
  }
});

test("an unresolved generator job stops the study before another submission", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  try {
    generator.faults.dropResponse = true;
    generator.faults.unavailableQueue = true;
    const dir = info.outputPath("run");
    await expect(
      capturePairs(page, generator.url, dir, undefined, 20000),
    ).rejects.toThrow(/Recheck generator/);
    expect(generator.submissions).toHaveLength(1);
    const run = JSON.parse(await readFile(path.join(dir, "run.json"), "utf8"));
    expect(run.attempts[0].take.status).toBe("review");
  } finally {
    await generator.stop();
  }
});
