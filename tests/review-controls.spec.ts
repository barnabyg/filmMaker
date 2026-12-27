import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";

// A killed CLI can otherwise leave an FFmpeg child holding the output files.
async function run(mode: string, dir: string, timeout: number) {
  const windows = process.platform === "win32";
  const child = spawn(
    process.execPath,
    ["qualification/calibrate.ts", mode, dir],
    {
      env: {
        ...process.env,
        FILMMAKER_WHISPER_CLI: "",
        FILMMAKER_WHISPER_MODEL: "",
        FILMMAKER_MANAGE_QWEN: "0",
        COMFYUI_URL: "http://127.0.0.1:1",
        FILMMAKER_VISION_MODEL: "",
      },
      detached: !windows,
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  let errors = "";
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  let cleanup: Promise<unknown> | undefined;
  const timer = setTimeout(() => {
    if (!child.pid || child.exitCode !== null) return;
    if (windows) {
      cleanup = promisify(execFile)(
        "taskkill.exe",
        ["/PID", String(child.pid), "/T", "/F"],
        { windowsHide: true, timeout: 30000 },
      ).catch(() => child.kill("SIGKILL"));
    } else {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }
  }, timeout);
  try {
    const [code] = await once(child, "close");
    if (code !== 0) throw Error(errors || "Calibration did not finish");
  } finally {
    clearTimeout(timer);
    await cleanup;
  }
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
