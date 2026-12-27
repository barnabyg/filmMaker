import { expect } from "@playwright/test";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { test, mockDraft, piratePlan } from "./planning-fixture.ts";
import { pirateDraft } from "../qualification/pirate.ts";
import { runQualification } from "./run-qualification.ts";
import {
  audibilityControls,
  controlSummary,
} from "../qualification/reliability-controls.ts";
import { soundEvents } from "../qualification/event-sound.ts";
import { studyCut } from "../qualification/h3-scoring.ts";
import { planned } from "../qualification/h3-protocol.ts";
import { h3Clip } from "./footage.ts";

test("audibility controls cannot establish named effects or dialogue", async () => {
  const info = test.info();
  const file = info.outputPath("clip.mp4");
  await h3Clip(file, "512x288", "red");
  const samples = await audibilityControls(file, info.outputDir);
  expect(samples.map((s) => s.actual)).toEqual(["pass", "fail"]);
  const totals = controlSummary([
    ...samples,
    { category: "appearance", expected: "fail", actual: "pass" },
    { category: "lamp", expected: "fail", actual: "inconclusive" },
    { category: "reveal", expected: "pass", actual: "fail" },
  ]);
  expect(totals.totals).toEqual({
    cases: 5,
    hits: 1,
    correctPasses: 1,
    falseAlarms: 1,
    missedCritical: 1,
    unresolved: 1,
    unresolvedCritical: 1,
  });
  expect(totals.blocked).toEqual(["appearance", "lamp", "reveal"]);
  const effect = await soundEvents(studyCut(planned[3]), file, true);
  expect(effect.critical).toBe("inconclusive");
  const line = await soundEvents(studyCut(planned[4]), file, false);
  expect(line.critical).not.toBe("pass");
});
import {
  lampChange,
  reveal,
  studyEvents,
  type Fact,
} from "../qualification/event-review.ts";

test("a visible action needs the right order and a held closing state", () => {
  const sample = (
    question: Fact["question"],
    frame: number,
    value: boolean | null,
  ): Fact => ({
    question,
    frame,
    seconds: frame / 24,
    value,
    comparedTo: undefined,
  });
  const dark = sample("lamp", 0, false);
  const lit = sample("lamp", 144, true);
  expect(lampChange([dark, lit, lit]).verdict).toBe("pass");
  expect(lampChange([lit, dark]).verdict).toBe("fail");
  const hidden = sample("burner", 144, false);
  expect(lampChange([dark, lit, hidden]).verdict).toBe("inconclusive");
  expect(lampChange([hidden, lit, dark])).toMatchObject({
    verdict: "fail",
    frame: 0,
  });
  expect(lampChange([dark, dark, lit]).verdict).toBe("fail");
  expect(lampChange([dark, lit, dark]).verdict).toBe("fail");
  expect(lampChange([dark, sample("lamp", 144, null), lit]).verdict).toBe(
    "inconclusive",
  );
  const view = (frame: number, eye: boolean | null, ship: boolean | null) => [
    sample("looking", frame, eye),
    sample("ship", frame, ship),
  ];
  expect(
    reveal([...view(12, true, false), ...view(24, true, true)]).verdict,
  ).toBe("pass");
  expect(
    reveal([...view(12, false, true), ...view(24, true, true)]).verdict,
  ).toBe("fail");
  expect(reveal(view(12, true, true)).verdict).toBe("inconclusive");
  expect(
    reveal([
      ...view(12, true, false),
      ...view(24, true, null),
      ...view(48, true, true),
    ]).verdict,
  ).toBe("pass");
  expect(
    reveal([
      ...view(12, false, null),
      ...view(24, true, false),
      ...view(48, true, true),
    ]).verdict,
  ).toBe("inconclusive");
  const wide = studyEvents("wide", [
    sample("feet", 192, false),
    sample("desk", 192, true),
  ]);
  expect(wide.framing?.verdict).toBe("fail");
  expect(wide.arrival.verdict).toBe("inconclusive");
  expect(wide.proximity.verdict).toBe("pass");
  expect(
    studyEvents("close", [sample("gaze", 144, true)]).framing?.verdict,
  ).toBe("inconclusive");
  expect(wide.appearance.verdict).toBe("inconclusive");
  expect(
    studyEvents("entrance", [
      sample("outside", 0, false),
      sample("inside", 168, false),
    ]).entrance?.verdict,
  ).toBe("fail");
  expect(
    studyEvents("entrance", [
      sample("outside", 0, false),
      sample("inside", 168, true),
    ]).entrance.verdict,
  ).toBe("inconclusive");
  expect(
    studyEvents("entrance", [
      sample("inside", 0, false),
      sample("inside", 168, true),
    ]).entrance.verdict,
  ).toBe("inconclusive");
  expect(
    studyEvents("prop", [dark, lit, lit, sample("burner", 0, false)]).lamp
      .verdict,
  ).toBe("inconclusive");
});

test("saved draft analysis verifies its bytes and leaves approval and the queue untouched", async ({
  services,
}, info) => {
  test.setTimeout(900000);
  const { generator, planner } = services;
  services.reply = piratePlan;
  await mockDraft(generator);
  const dir = info.outputPath("study");
  await pirateDraft(dir, {
    backend: generator.url,
    planner,
    filmTimeoutMs: 45000,
  });
  const review = path.join(dir, "draft-review.json");
  const before = await readFile(review, "utf8");
  const mp4 = path.join(dir, "draft.mp4");
  const original = await readFile(mp4);
  const root = info.outputPath("results");
  const score = () =>
    runQualification(
      ["qualification/reliability.ts", "--pirate", dir],
      240000,
      { FILMMAKER_QUALIFICATION_DIR: root, COMFYUI_URL: generator.url },
    );
  await writeFile(mp4, "wrong film");
  await expect(score()).rejects.toThrow(/draft digest/i);
  await writeFile(mp4, original);
  await score();
  const [run] = await readdir(root);
  const result = JSON.parse(
    await readFile(path.join(root, run, "report.json"), "utf8"),
  );
  expect(result.qualified).toBe(false);
  expect(result.development[0].sha256).toBe(JSON.parse(before).sha256);
  expect(result.development[0].events.appearance.verdict).toBe("inconclusive");
  const requests: string[] = [];
  const vision = createServer(async (req, res) => {
    const bytes = [];
    for await (const chunk of req) bytes.push(chunk);
    const data = JSON.parse(Buffer.concat(bytes).toString() || "{}");
    if (req.url === "/api/show")
      return res.end('{"model_info":{},"capabilities":["vision"]}');
    if (req.url === "/api/tags")
      return res.end(
        '{"models":[{"name":"fixture:local","digest":"test","size":1024}]}',
      );
    if (req.url === "/api/ps") return res.end('{"models":[]}');
    if (req.url === "/api/generate") return res.end('{"done":true}');
    const content = data.messages.at(-1).content;
    requests.push(content);
    if (requests.length === 2)
      return res.end('{"done":true,"done_reason":"length"}');
    const { frame } = JSON.parse(content);
    const key = data.format.required[0];
    const yes =
      key === "appearance"
        ? frame < 336
        : key === "ship"
          ? frame >= 336
          : key === "looking"
            ? frame >= 384
            : true;
    const evidence = {
      answer: yes ? "yes" : "no",
      observation:
        requests.length === 1
          ? "No, they differ."
          : requests.length === 4
            ? "Frame 1000 shows a match."
            : requests.length === 5
              ? "unknown"
              : requests.length === 6
                ? "no."
                : "Fixture state",
    };
    res.end(
      JSON.stringify({
        done: true,
        message: { content: JSON.stringify({ [key]: evidence }) },
      }),
    );
  });
  vision.listen(0, "127.0.0.1");
  await once(vision, "listening");
  try {
    const address = vision.address();
    if (!address || typeof address === "string") throw Error("No service");
    generator.faults.freeVram = 8 * 1024 ** 3;
    generator.faults.unavailableQueue = true;
    await runQualification(
      ["qualification/reliability.ts", "--pirate", dir],
      240000,
      {
        FILMMAKER_QUALIFICATION_DIR: root,
        COMFYUI_URL: generator.url,
        FILMMAKER_VISION_MODEL: "fixture:local",
        FILMMAKER_VISION_PORT: String(address.port),
      },
    );
  } finally {
    vision.close();
  }
  const next = (await readdir(root)).find((n) => n !== run);
  if (!next) throw Error("Expected separate results for the next evaluation.");
  const scored = JSON.parse(
    await readFile(path.join(root, next, "report.json"), "utf8"),
  );
  const { events, audio } = scored.development[0];
  expect(scored.development[0].issue).toContain("incomplete");
  expect(scored.development[0].evidence[0]).toMatchObject({
    value: null,
    answer: "yes",
    flag: "Contradictory answer",
  });
  for (const index of [4, 5])
    expect(scored.development[0].evidence[index]).toMatchObject({
      value: null,
      answer: "no",
      flag: "Missing observation",
    });
  expect(scored.development[0].evidence[3].value).toBeNull();
  expect(scored.development[0].evidence[1].value).toBeNull();
  expect(scored.development[0].evidence[2].frame).toBe(336);
  expect(scored.development[0].evidence[2].value).toBe(false);
  expect(events.appearance.verdict).toBe("fail");
  expect(events.reveal).toMatchObject({ verdict: "fail", seconds: 14 });
  expect(events.extension.verdict).toBe("pass");
  expect(audio.critical).toBe("pass");
  expect(audio.incidental.length).toBeGreaterThan(0);
  expect(requests.length).toBeGreaterThan(20);
  for (const request of requests)
    expect(request).not.toMatch(
      /expected|premature|draft|pirate|before looking|answer key|\.mp4/i,
    );
  expect(generator.submissions).toHaveLength(4);
  expect(await readFile(review, "utf8")).toBe(before);
});
