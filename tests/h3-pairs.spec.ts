import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFile, writeFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { runQualification } from "./run-qualification.ts";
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
  // Allow ten studio submissions and teardown in addition to the bounded
  // media fixtures, validation subprocesses and offline scoring phase.
  test.setTimeout(25 * 60 * 1000);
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
    expect(summary.pairs[1].regressions).toEqual(["motion", "usability"]);
    expect(summary.byCriterion.motion).toEqual(summary.counts);
    expect(summary.prediction).toMatchObject({
      passedDrafts: 2,
      passedFinalsGivenDraftPass: 1,
      unresolvedFinalsGivenDraftPass: 0,
    });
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
    expect(costs.estimated.directRenderSeconds).toBe(500);
    expect(costs.estimated.extraSecondsBeforeSkipping).toBe(119);
    expect(costs.estimated.netSavingSeconds).toBe(103);
    expect(costs.estimated.netSavingWithoutLostFinalsSeconds).toBe(-8);
    const extra = structuredClone(review);
    extra.retries.push(
      { shot: "close", pass: "final", renderSeconds: 7, reviewSeconds: 0 },
      { shot: "prop", pass: "final", renderSeconds: 11, reviewSeconds: 3 },
    );
    extra.exceptionReviews = [
      { shot: "close", pass: "final", seconds: 6 },
      { shot: "close", pass: "draft", seconds: 2 },
    ];
    await writeFile(reviewPath, JSON.stringify(extra));
    report();
    const withExtras = JSON.parse(
      await readFile(path.join(dir, "report.json"), "utf8"),
    );
    expect(withExtras.measured.totalSeconds).toBe(703);
    expect(withExtras.estimated.directSeconds).toBe(582);
    expect(withExtras.estimated.extraSecondsBeforeSkipping).toBe(121);
    expect(withExtras.estimated.netSavingSeconds).toBe(115);
    expect(withExtras.estimated.netSavingWithoutLostFinalsSeconds).toBe(4);
    await writeFile(reviewPath, JSON.stringify(review));
    report();
    expect(summary.recommendation).toContain("manual review");
    const changed = structuredClone(run);
    changed.attempts[3].graph["124"].inputs.steps = 5;
    await writeFile(path.join(dir, "run.json"), JSON.stringify(changed));
    expect(report).toThrow(/inputs/);
    const automatic = () =>
      execFileSync(
        process.execPath,
        ["qualification/report-h3-pairs.ts", dir, "--auto"],
        {
          timeout: 60000,
          stdio: "pipe",
          env: {
            ...process.env,
            FILMMAKER_VISION_MODEL: "",
            FILMMAKER_WHISPER_CLI: "",
            COMFYUI_URL: "http://127.0.0.1:1",
          },
        },
      );
    expect(automatic).toThrow(/inputs/);
    const revised = structuredClone(run);
    revised.shots[0].action = "Walk in the opposite direction";
    await writeFile(path.join(dir, "run.json"), JSON.stringify(revised));
    expect(automatic).toThrow(/frozen/i);
    await writeFile(path.join(dir, "run.json"), JSON.stringify(run));
    const media = path.join(dir, run.attempts[1].file);
    const saved = await readFile(media);
    await writeFile(media, "substituted");
    expect(automatic).toThrow(/library copy/i);
    await writeFile(media, saved);
    const savedReview = await readFile(reviewPath, "utf8");
    const prompts: { content: string; images: string[] }[] = [];
    const vision = createServer(async (req, res) => {
      const bytes = [];
      for await (const chunk of req) bytes.push(chunk);
      const data = JSON.parse(Buffer.concat(bytes).toString() || "{}");
      if (req.url === "/api/show")
        return res.end(
          JSON.stringify({ model_info: {}, capabilities: ["vision"] }),
        );
      if (req.url === "/api/tags")
        return res.end(
          JSON.stringify({
            models: [{ name: "study:local", digest: "fixture", size: 1024 }],
          }),
        );
      if (req.url === "/api/ps") return res.end('{"models":[]}');
      if (req.url === "/api/generate") return res.end('{"done":true}');
      if (req.url !== "/api/chat") return res.writeHead(404).end();
      const prompt = data.messages.at(-1);
      prompts.push(prompt);
      const issue = prompt.content.includes("threshold");
      const timingEvidence = issue
        ? "The rider exits the workshop through the doorway."
        : prompt.content.includes("lamp")
          ? "The lamp lights between frames 999 and 1001."
          : "The planned state is visible.";
      const finding = {
        status: "consistent",
        frame: 24,
        observation: "Visible at one second.",
      };
      res.end(
        JSON.stringify({
          done: true,
          message: {
            content: JSON.stringify({
              identity: finding,
              framing: finding,
              motion: { ...finding, frame: 239 },
              timing: {
                ...finding,
                observation: timingEvidence,
                frame: data.format.properties.timing.properties.frame.enum[0],
              },
              direction: issue
                ? { ...finding, status: "issue", observation: "Moving away." }
                : finding,
            }),
          },
        }),
      );
    });
    vision.listen(0, "127.0.0.1");
    await once(vision, "listening");
    try {
      const address = vision.address();
      if (!address || typeof address === "string") throw Error("Missing port");
      generator.faults.unavailableQueue = true;
      generator.faults.freeVram = 8 * 1024 ** 3;
      const whisper = info.outputPath("whisper.mjs");
      await writeFile(
        whisper,
        `
        import {writeFileSync} from "node:fs";
        writeFileSync("line-0.wav.json", JSON.stringify({
          result:{language:"en"},transcription:[{text:"The last train has gone.",offsets:{from:2000,to:7000}}]}));
      `,
      );
      await runQualification(
        [
          "qualification/report-h3-pairs.ts",
          path.relative(process.cwd(), dir),
          "--auto",
        ],
        480000,
        {
          COMFYUI_URL: generator.url,
          FILMMAKER_VISION_MODEL: "study:local",
          FILMMAKER_VISION_PORT: String(address.port),
          FILMMAKER_WHISPER_CLI: whisper,
          FILMMAKER_WHISPER_MODEL: whisper,
        },
      );
    } finally {
      vision.close();
    }
    expect(generator.submissions).toHaveLength(10);
    expect(prompts).toHaveLength(9);
    for (const prompt of prompts) {
      expect(prompt.content).not.toMatch(
        /draft|final|7100[1-5]|\.mp4|512|1024/,
      );
      const frames = JSON.parse(prompt.content).currentFrames;
      expect(frames).toEqual(
        expect.arrayContaining([0, 24, 48, 144, 168, 192, 239]),
      );
      expect(Math.max(...frames)).toBe(239);
      expect(prompt.images).toHaveLength(2 + frames.length);
      expect(prompt.images[0]).toEqual(
        (await readFile("examples/cyclist/rider.jpg")).toString("base64"),
      );
    }
    const [batch] = await readdir(path.join(dir, "scoring"));
    const output = path.join(dir, "scoring", batch);
    const blind = JSON.parse(
      await readFile(path.join(output, "blind.json"), "utf8"),
    );
    expect(blind.clips).toHaveLength(9);
    for (const clip of blind.clips) {
      expect(clip).not.toHaveProperty("pass");
      expect(clip.scores.identity).toBe("pass");
      expect(clip.scores.timing).toBe("pass");
      expect(clip.scores.sound).toBe("inconclusive");
      expect(clip.observations).toContain("1.00 s");
      const seconds = new Map([
        ["wide", 8],
        ["close", 6],
        ["entrance", 7],
        ["prop", 6],
        ["line", 7],
      ]).get(clip.shot);
      expect(clip.observations).toContain(`timing ${seconds}.00 s`);
      expect(clip.observations).toContain("motion 9.96 s");
      expect(clip.reviewSeconds).toBeGreaterThan(0);
    }
    const auto = JSON.parse(
      await readFile(path.join(output, "report.json"), "utf8"),
    );
    expect(auto.counts).toMatchObject({ "fail/fail": 1, inconclusive: 4 });
    expect(auto.pairs[2].draft.scores.direction).toBe("fail");
    expect(auto.pairs[2].draft.scores.timing).toBe("inconclusive");
    expect(auto.pairs[2].draft.visual.checks.timing.verdict).toBe("pass");
    expect(auto.pairs[3].final.scores.timing).toBe("inconclusive");
    expect(auto.pairs[3].final.observations).toContain("unsampled frame");
    expect(auto.pairs[4].draft.scores.timing).toBe("pass");
    expect(auto.pairs[4].draft.audio.findings).toContainEqual(
      expect.objectContaining({
        check: "line",
        start: 2,
        end: 7,
        words: "pass",
      }),
    );
    expect(auto.pairs[4].draft.audio.transcriber.scripted).toBe(true);
    expect(auto.pairs[4].draft.evaluationVram.source).toBe("nvidia-smi");
    expect(auto.measured.retrySeconds).toBe(25);
    expect(auto.measured.evaluationSeconds).toBeGreaterThan(0);
    expect(auto.measured.failures).toHaveLength(1);
    expect(auto.prediction.passedDrafts).toBe(0);
    expect(auto.byCriterion.sound.inconclusive).toBe(5);
    expect(auto.measured.totalSeconds).toBeCloseTo(
      auto.measured.renderSeconds + auto.measured.evaluationSeconds + 25,
    );
    expect(await readFile(reviewPath, "utf8")).toBe(savedReview);
    expect(
      JSON.parse(await readFile(path.join(dir, "report.json"), "utf8")),
    ).toEqual(costs);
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
