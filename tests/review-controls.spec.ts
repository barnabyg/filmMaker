import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";

const run = promisify(execFile);

test("the audio report keeps unresolved critical cases separate from missed errors", async () => {
  const info = test.info();
  const dir = info.outputPath("sound");
  await run(process.execPath, ["qualification/calibrate.ts", "audio", dir], {
    env: {
      ...process.env,
      FILMMAKER_WHISPER_CLI: "",
      FILMMAKER_WHISPER_MODEL: "",
    },
    timeout: 90000,
    windowsHide: true,
  });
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
  await expect(
    run(process.execPath, ["qualification/calibrate.ts", "audio", dir], {
      timeout: 90000,
      windowsHide: true,
    }),
  ).rejects.toThrow(/EEXIST/);
});

test("absent vision leaves the correct and deliberately wrong controls unscored", async () => {
  const info = test.info();
  test.setTimeout(300000);
  const dir = info.outputPath("controls");
  await run(process.execPath, ["qualification/calibrate.ts", "picture", dir], {
    env: {
      ...process.env,
      FILMMAKER_MANAGE_QWEN: "0",
      COMFYUI_URL: "http://127.0.0.1:1",
      FILMMAKER_VISION_MODEL: "",
    },
    timeout: 240000,
    windowsHide: true,
  });
  const report = JSON.parse(
    await readFile(info.outputPath("controls", "picture.json"), "utf8"),
  );
  expect(report.cases).toHaveLength(10);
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
