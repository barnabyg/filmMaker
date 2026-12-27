import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { audioControls } from "../qualification/audio-controls.ts";
import { assessAudio } from "../server/audio-evaluation.ts";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";
import { defaultExport, type Cut } from "../shared/film.ts";

for (const [name, times, verdict] of [
  ["regular", [0.4, 0.9, 1.4, 1.9, 2.4, 2.9, 3.4], "pass"],
  ["irregular", [0.4, 0.9, 1.6, 1.8, 2.3, 3.3], "fail"],
  ["one", [0.8], "fail"],
  ["silent", [], "fail"],
] as const) {
  test(`quiet watch cue detects the rhythm of the ${name} sample`, async () => {
    test.setTimeout(180000);
    const info = test.info();
    const board = blankStoryboard();
    const shot = { ...blankShot(), duration: 4, sound: "Faint watch ticking" };
    board.shots = [shot];
    const cut: Cut = {
      board,
      id: 1,
      projectId: "ticks",
      takeIds: ["1"],
      status: "ready",
      settings: defaultExport,
    };
    const pcm = Buffer.alloc(4 * 16000 * 2);
    for (const t of times) pcm.writeInt16LE(100, 2 * Math.round(t * 16000));
    const file = info.outputPath(`${name}.wav`);
    execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "s16le",
        "-ar",
        "16000",
        "-ac",
        "1",
        "-i",
        "pipe:0",
        file,
      ],
      { input: pcm, timeout: 60000 },
    );
    const [cue] = (
      await assessAudio(cut, file, { waveformOnly: true, decodeTimeout: 30000 })
    ).findings;
    expect(cue.rhythm?.verdict).toBe(verdict);
    expect(cue.verdict).toBe(times.length ? "inconclusive" : "fail");
  });
}

test("a silent export passes planned silence only when no dialogue is required", async () => {
  test.setTimeout(180000);
  const inspect = () =>
    assessAudio(cut, file, { waveformOnly: true, decodeTimeout: 30000 });
  const info = test.info();
  const board = blankStoryboard();
  const shot = { ...blankShot(), sound: "Intentional silence" };
  board.shots = [shot];
  const cut: Cut = {
    board,
    id: 10,
    projectId: "speech",
    takeIds: ["10"],
    status: "ready",
    settings: defaultExport,
  };
  const file = info.outputPath("silence.wav");
  expect((await inspect()).score.verdict).toBe("inconclusive");
  execFileSync(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=r=16000:d=1",
      file,
    ],
    { timeout: 60000 },
  );
  expect((await inspect()).score.verdict).toBe("pass");
  shot.prompt = "<d>[English] Good morning.</d>";
  const report = await inspect();
  expect(report.score.verdict).toBe("fail");
  expect(report.findings).toContainEqual(
    expect.objectContaining({
      check: "line",
      start: 0,
      end: 1,
      verdict: "fail",
    }),
  );
});

test("calibrate decoded audio against planned joins, silence and speech windows", async () => {
  const info = test.info();
  const rows = await audioControls(info.outputPath("controls"));
  expect(rows.map((r) => [r.id, r.expected, r.actual])).toEqual([
    ["silence", "pass", "pass"],
    ["noise-in-silence", "fail", "fail"],
    ["missing-cue", "fail", "fail"],
    ["unidentified-cue", "pass", "inconclusive"],
    ["steady-join", "pass", "pass"],
    ["level-jump", "fail", "fail"],
    ["planned-jump", "pass", "pass"],
    ["changed-ambience", "fail", "inconclusive"],
    ["missing-line", "fail", "fail"],
    ["late-line", "fail", "fail"],
    ["truncated-line", "fail", "fail"],
    ["changed-speaker", "fail", "inconclusive"],
  ]);
  expect(rows.at(-1)?.evidence.observed).toContain("Possible speaker change");
  expect(
    rows.every((row) => row.source === "waveform" && !row.transcriber),
  ).toBe(true);
});

test("scripted transcription cannot certify a speaker or rescue missed timing", async () => {
  // Includes two input voices, two AAC batches and five line extractions.
  test.setTimeout(840000);
  const info = test.info();
  const dir = info.outputPath("signals");
  await mkdir(dir);
  for (const [name, hz] of [
    ["line", 130],
    ["other", 240],
  ] as const)
    execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-nostdin",
        "-f",
        "lavfi",
        "-i",
        `sine=frequency=${hz}:duration=2`,
        path.join(dir, `${name}.wav`),
      ],
      { timeout: 60000 },
    );
  const script = path.join(dir, "test.mjs");
  await writeFile(
    script,
    `
    import {writeFileSync} from 'node:fs';
    for(const f of process.argv.filter(arg=>arg.endsWith(".wav"))){
      const wrongLanguageCase = f === "line-2.wav";
      writeFileSync(f+".json", JSON.stringify({result:{language:wrongLanguageCase ? "fr" : "en"},transcription:[{text:wrongLanguageCase ? "Bonjour." : "The last train has gone."}]}));
    }
  `,
  );
  const original = process.env;
  try {
    process.env = {
      ...original,
      FILMMAKER_WHISPER_CLI: script,
      FILMMAKER_WHISPER_MODEL: script,
    };
    const rows = await audioControls(info.outputPath("controls"), dir);
    expect(
      rows
        .filter((row) => row.scripted)
        .map((row) => [row.id, row.expected, row.actual]),
    ).toEqual([
      ["correct-words", "pass", "pass"],
      ["wrong-words", "fail", "fail"],
      // Misheard words cannot earn credit for spotting a language change.
      ["wrong-language", "fail", "pass"],
    ]);
    expect(rows.find((row) => row.id === "wrong-language")?.category).toBe(
      "language",
    );
    expect(
      rows
        .slice(-3)
        .filter((row) => row.source === "waveform" && !row.transcriber)
        .map((row) => [row.id, row.expected, row.actual]),
    ).toEqual([
      ["different-voice", "fail", "inconclusive"],
      ["late-speech", "fail", "fail"],
      ["truncated-speech", "fail", "fail"],
    ]);
  } finally {
    process.env = original;
  }
});
