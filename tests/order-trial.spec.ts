import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { blindReview, reviewMedia } from "../qualification/order-blind.ts";
import { score } from "../qualification/order-score.ts";
import {
  persistentBlack,
  plan,
  validate,
  validateInputs,
} from "../qualification/order-trial.ts";

test("freeze six wide to medium comparisons and prevent duplicate or unmatched spend", () => {
  const cases = plan();
  expect(cases).toHaveLength(24);
  expect(new Set(cases.map((c) => c.seed)).size).toBe(6);
  expect(() => validate(cases)).not.toThrow();
  expect(() => validate([...cases, cases[0]])).toThrow();
  for (const change of [
    { seed: 9 },
    { left: "Bob" as const },
    { prompt: "new" },
    { size: "medium" as const },
  ]) {
    expect(() =>
      validate([{ ...cases[0], ...change }, ...cases.slice(1)]),
    ).toThrow();
  }
});

test("two consecutive unreadable joins halt spending", () => {
  expect(persistentBlack([[242], [], [], [0]])).toBe(true);
  expect(persistentBlack([[0], [242], [], [0]])).toBe(false);
  expect(persistentBlack([[242], [], [242]])).toBe(false);
});

test("human review contains only shuffled anonymous pairs and reference pictures", () => {
  const { key, html } = blindReview(
    ["alicePic", "bobPic"],
    [
      {
        wide: "wideA",
        medium: "mediumA",
        outgoing: "lastA",
        incoming: "firstA",
        condition: "baseline",
      },
      {
        wide: "wideB",
        medium: "mediumB",
        outgoing: "lastB",
        incoming: "firstB",
        condition: "candidate",
      },
    ],
    () => 0,
  );
  expect(Object.values(key)).toEqual([1, 0]);
  expect(html.indexOf("wideB")).toBeLessThan(html.indexOf("wideA"));
  expect(html).toContain("firstA");
  expect(html).toContain("lastB");
  expect(html).not.toMatch(
    /baseline|candidate|3418|prompt|screen left|order-208/i,
  );
});

test("score only observed joins, include unknowns, and refuse to certify black frames", () => {
  const alice = {
    left: "Alice",
    swap: "no",
    identityLoss: "no",
    unreadable: "no",
  };
  const bob = {
    left: "Bob",
    swap: "yes",
    identityLoss: "yes",
    unreadable: "no",
  };
  const scores = {
    a: [alice, alice],
    b: [bob, alice],
    c: [bob, bob],
    d: [alice, alice],
  };
  const records = Array.from({ length: 9 }, (_, i) => ({
    black: i === 6 ? [242] : [],
    elapsedMs: 10,
  }));
  const result = score(records, { a: 0, b: 1, c: 2, d: 3 }, scores, [
    "fail",
    "pass",
    "inconclusive",
    "pass",
  ]);
  expect(result.baseline).toMatchObject({
    takes: 5,
    elapsedMs: 50,
    complete: 2,
    scored: 2,
    planned: 2,
    identityLoss: 2,
    swaps: 2,
    falseAlarms: 1,
    negatives: 1,
    inconclusive: 1,
    unpaired: 1,
  });
  expect(result.candidate).toMatchObject({
    takes: 4,
    complete: 2,
    scored: 2,
    planned: 0,
    reversals: 1,
    misses: 1,
    positives: 1,
    unknown: 1,
    unreadable: 1,
  });
  expect(
    score(records, { a: 0, b: 1, c: 2, d: 3 }, { a: [alice, alice] }, [])
      .candidate.scored,
  ).toBe(0);
  expect(() =>
    score(records, { a: 0, b: 1, c: 2, d: 3 }, { e: [alice, alice] }, []),
  ).toThrow();
});

test("browser exports anonymous scores for each clip with no default vote", async ({
  page,
}) => {
  const { html, key } = blindReview(
    ["", ""],
    [{ wide: "", medium: "", outgoing: "", incoming: "" }],
  );
  await page.setContent(html);
  await expect(page.getByText(/ignore voices/i)).toBeVisible();
  await expect(
    page.getByText(/use the stills to judge the cut/i),
  ).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: /swapped places within this video/i }),
  ).toHaveCount(2);
  const controls = page.getByRole("combobox");
  await expect(controls).toHaveCount(8);
  for (const field of await controls.all()) {
    await expect(field).toHaveValue("");
    await field.selectOption("unknown");
  }
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save scores" }).click();
  const scores = JSON.parse(
    await readFile(await (await download).path(), "utf8"),
  );
  expect(Object.keys(scores)).toEqual(Object.keys(key));
  expect(
    score(
      [
        { black: [], elapsedMs: 1 },
        { black: [], elapsedMs: 1 },
      ],
      key,
      scores,
      [],
    ).baseline,
  ).toMatchObject({
    unknown: 1,
    identityUnknown: 2,
    swapUnknown: 2,
    unreadableUnknown: 2,
  });
});

test("reject altered settings, portrait order or take pairing in saved evidence", () => {
  const [clip] = plan();
  const portraits = ["alice.png", "bob.png"].map((name, i) => ({
    name,
    sha256: String(i),
  }));
  const take = {
    prompt: clip.prompt,
    seed: 3418,
    profile: "h3-ref2va@1",
    settings: { frames: 243, fps: 24, width: 512, height: 288 },
    references: portraits.map((image) => ({
      role: "Character" as const,
      image,
    })),
  };
  expect(() => validateInputs(clip, take, portraits)).not.toThrow();
  for (const changes of [
    { references: [...take.references].reverse() },
    { seed: 9 },
    { prompt: "new" },
    { settings: { ...take.settings, width: 640 } },
  ]) {
    expect(() =>
      validateInputs(clip, { ...take, ...changes }, portraits),
    ).toThrow();
  }
});

test("blind copies retain playable timing and strip embedded workflow tags", async () => {
  const source = test.info().outputPath("private.mp4");
  execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=red:s=64x64:r=24:d=1",
      "-metadata",
      "prompt=baseline-settings",
      "-movflags",
      "use_metadata_tags",
      "-c:v",
      "libx264",
      source,
    ],
    { timeout: 120000 },
  );
  expect((await readFile(source)).includes("baseline-settings")).toBe(true);
  const anonymous = Buffer.from(reviewMedia(source), "base64");
  expect(anonymous.includes("baseline-settings")).toBe(false);
  const duration = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "csv=p=0",
      "pipe:0",
    ],
    { input: anonymous, timeout: 120000 },
  );
  expect(Number(duration.toString())).toBe(1);
});
test("separate machine verdicts, missing comparisons and consistent reversals", () => {
  const bob = { left: "Bob", identityLoss: "no", swap: "no", unreadable: "no" };
  const records = Array.from({ length: 6 }, (_, i) => ({
    black: i === 2 ? [242] : [],
    elapsedMs: 1,
  }));
  const result = score(
    records,
    { a: 0, b: 1, c: 2 },
    { a: [bob, bob], b: [bob, bob] },
    ["pass", "pass", "fail"],
  );
  expect(result.baseline).toMatchObject({
    pairedSeeds: 1,
    bothReversed: 1,
    evaluatorPass: 1,
    evaluatorFail: 1,
    inconclusive: 0,
  });
  expect(result.candidate).toMatchObject({
    pairedSeeds: 1,
    unknown: 1,
    evaluatorPass: 0,
    inconclusive: 1,
  });
});
test("distinguish a sampled swap from consistently reversed order and uncertain identity", () => {
  const yes = {
    left: "Alice",
    identityLoss: "no",
    swap: "yes",
    unreadable: "no",
  };
  const no = { ...yes, swap: "no", left: "Bob" };
  const records = Array.from({ length: 4 }, () => ({
    black: [],
    elapsedMs: 1,
  }));
  const result = score(
    records,
    { a: 0, b: 1 },
    { a: [no, yes], b: [no, yes] },
    ["fail", "inconclusive"],
    [
      ["pass", "fail"],
      ["pass", "pass"],
      ["fail", "fail"],
      ["inconclusive", "pass"],
    ],
  );
  expect(result.baseline.withinShot).toMatchObject({
    swaps: 1,
    misses: 1,
    falseAlarms: 1,
    positives: 1,
    negatives: 1,
  });
  expect(result.candidate.withinShot).toMatchObject({
    swaps: 0,
    inconclusive: 1,
    positives: 0,
    negatives: 1,
    falseAlarms: 0,
  });
  expect(result.baseline.boundaries).toMatchObject({ correct: 2, compared: 2 });
  expect(result.candidate.boundaries).toMatchObject({
    correct: 1,
    compared: 1,
    inconclusive: 1,
  });
});
