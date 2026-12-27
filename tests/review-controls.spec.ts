import { readFile } from "node:fs/promises";
import { runQualification } from "./run-qualification.ts";
import { expect, test } from "@playwright/test";

function run(mode: string, dir: string, timeout: number) {
  return runQualification(["qualification/calibrate.ts", mode, dir], timeout);
}

test("the audio report keeps unresolved critical cases separate from missed errors", async () => {
  test.setTimeout(300000);
  const info = test.info();
  const dir = info.outputPath("sound");
  await run("audio", dir, 90000);
  const report = JSON.parse(
    await readFile(info.outputPath("sound", "audio.json"), "utf8"),
  );
  expect(report.categories.silence).toMatchObject({
    hits: 1,
    correctPasses: 1,
    unresolved: 0,
  });
  expect(report.categories.join).toMatchObject({
    hits: 1,
    correctPasses: 2,
    unresolvedCritical: 1,
    missedCritical: 0,
  });
  expect(report.totals.cases).toBe(report.cases.length);
  expect(report.sources.waveform).toEqual(report.totals);
  for (const name of ["missing", "late", "truncated"])
    expect(report.categories[name].hits).toBe(1);
  expect(report.cases).toContainEqual(
    expect.objectContaining({
      id: "missing-line",
      actual: "fail",
      source: "waveform",
    }),
  );
  await expect(run("audio", dir, 90000)).rejects.toThrow(/EEXIST/);
});

test("absent vision leaves the correct and deliberately wrong controls unscored", async () => {
  const info = test.info();
  // Ten files, each with one encode and two decodes bounded at 15 s each.
  test.setTimeout(600000);
  const dir = info.outputPath("controls");
  await run("picture", dir, 540000);
  const report = JSON.parse(
    await readFile(info.outputPath("controls", "picture.json"), "utf8"),
  );
  expect(report.cases).toHaveLength(10);
  const motion = (id: string) =>
    report.cases.find((row: { id: string }) => row.id === id).motion;
  expect(motion("extension-pass")[0].still).toBe(false);
  expect(motion("extension-fail")[0].still).toBe(true);
  expect(motion("intentional-cut-pass")[1].unchangedJoin).toBe(false);
  expect(motion("intentional-cut-fail")[1].unchangedJoin).toBe(true);
  expect(report.totals).toMatchObject({
    cases: 10,
    hits: 0,
    missedCritical: 0,
    falseAlarms: 0,
    unresolved: 10,
    unresolvedCritical: 5,
  });
  for (const category of [
    "extension",
    "entrance",
    "identity",
    "prop",
    "intentional-cut",
  ]) {
    expect(report.categories[category]).toMatchObject({
      cases: 2,
      unresolvedCritical: 1,
    });
  }
  for (const row of report.cases) {
    expect(row.actual).toBe("inconclusive");
    expect(row.issue).toMatch(/vision model/i);
    expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
  }
});
