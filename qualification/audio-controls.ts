import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { assessAudio } from "../server/audio-evaluation.ts";
import type { AudioFinding } from "../shared/audio.ts";
import type { Cut } from "../shared/film.ts";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";

const rate = 16000;
type Control = {
  id: string;
  check: AudioFinding["check"];
  dimension?: "words" | "language" | "missing" | "late" | "truncated";
  expected: "pass" | "fail";
  signal: Buffer;
  sound?: string;
  continuity?: string;
  line?: { start: number; end: number; text?: string; language?: string };
};

// The PCM recipe and the expected observation are specified together before
// encoding. Only the named event in each interval is under test.
function waveform(): Control[] {
  const quiet = Buffer.alloc(2 * rate);
  function tone(hz = 130, start = 0, end = 1, level = 9000) {
    const buffer = Buffer.alloc(2 * rate);
    for (let n = Math.round(start * rate); n < Math.round(end * rate); n++)
      buffer.writeInt16LE(
        Math.round(level * Math.sin((n * 2 * Math.PI * hz) / rate)),
        2 * n,
      );
    return buffer;
  }
  const line = { start: 0.12, end: 0.72 };
  return [
    {
      id: "silence",
      check: "silence",
      expected: "pass",
      sound: "Intentional silence",
      signal: quiet,
    },
    {
      id: "noise-in-silence",
      check: "silence",
      expected: "fail",
      sound: "Intentional silence",
      signal: tone(130, 0.12, 0.88),
    },
    {
      id: "missing-cue",
      check: "cue",
      expected: "fail",
      sound: "Sustained tone",
      signal: quiet,
    },
    {
      id: "unidentified-cue",
      check: "cue",
      expected: "pass",
      sound: "Sustained tone",
      signal: tone(130, 0.12),
    },
    { id: "steady-join", check: "join", expected: "pass", signal: tone() },
    {
      id: "level-jump",
      check: "join",
      expected: "fail",
      signal: tone(130, 0, 1, 900),
    },
    {
      id: "planned-jump",
      check: "join",
      expected: "pass",
      signal: tone(),
      continuity: "Change of perspective",
    },
    {
      id: "changed-ambience",
      check: "join",
      expected: "fail",
      signal: tone(4000, 0, 0.9),
    },
    {
      id: "missing-line",
      dimension: "missing",
      check: "line",
      expected: "fail",
      line,
      signal: quiet,
    },
    {
      id: "late-line",
      dimension: "late",
      check: "line",
      expected: "fail",
      line,
      signal: tone(130, 0.82, 0.98),
    },
    {
      id: "truncated-line",
      dimension: "truncated",
      check: "line",
      expected: "fail",
      line,
      signal: tone(130, 0.12, 0.33),
    },
    {
      id: "changed-speaker",
      check: "speaker",
      expected: "fail",
      line,
      signal: tone(260, 0.12, 0.72),
    },
  ];
}

async function measure(
  file: string,
  controls: Control[],
  waveformOnly: boolean,
) {
  const board = blankStoryboard();
  const cut: Cut = {
    id: 1,
    projectId: "audio-controls",
    status: "ready",
    board,
    takeIds: [],
    settings: { fps: 24, width: 512, height: 288 },
  };
  board.brief.performances = [];
  for (const { signal, sound, continuity, line } of controls) {
    const shot = blankShot();
    shot.duration = signal.length / (2 * rate);
    shot.sound = sound ?? "";
    shot.continuity = continuity ?? "";
    board.shots.push(shot);
    cut.takeIds.push(shot.id);
    if (line)
      board.brief.performances.push({
        voice: 1,
        speaker: "Rider",
        language: "English",
        offScreen: false,
        shotId: shot.id,
        text: "The last train has gone.",
        ...line,
      });
  }
  execFileSync(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-n",
      "-f",
      "s16le",
      "-ar",
      String(rate),
      "-ac",
      "1",
      "-i",
      "pipe:0",
      "-c:a",
      "aac",
      file,
    ],
    {
      input: Buffer.concat(controls.map((c) => c.signal)),
      timeout: 30000,
      windowsHide: true,
    },
  );
  const report = await assessAudio(cut, file, {
    waveformOnly,
    decodeTimeout: 30000,
  });
  return controls.map(({ id, check, dimension, expected }, i) => {
    const evidence = report.findings.find(
      (f) => f.shot === i + 1 && f.check === check,
    );
    if (!evidence) throw Error(`No ${check} evidence for ${id}.`);
    // A word error is not evidence of a language error. Measure only the
    // labelled dimension even when the line as a whole failed another check.
    const transcript = dimension === "words" || dimension === "language";
    const actual = transcript
      ? evidence[dimension]
      : dimension
        ? evidence.activity
        : evidence.verdict;
    const transcriber = transcript ? report.transcriber : undefined;
    const source = !transcript
      ? "waveform"
      : !transcriber
        ? "unavailable"
        : transcriber.scripted
          ? "scripted"
          : "transcription";
    return {
      id,
      category: dimension ?? check,
      expected,
      actual: actual ?? "inconclusive",
      evidence,
      evaluator: report.score.evaluator,
      scripted: transcriber?.scripted ?? false,
      source,
      transcriber,
    } as const;
  });
}

// Input is a locally prepared utterance with the fixed words below. The
// transcript under test never supplies the labels or the expected timing.
function speech(dir: string): Control[] {
  function voice(name: string) {
    const pcm = execFileSync(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-i",
        path.join(dir, name),
        "-vn",
        "-f",
        "s16le",
        "-ac",
        "1",
        "-ar",
        String(rate),
        "pipe:1",
      ],
      { timeout: 60000, windowsHide: true },
    );
    if (pcm.length < 2 * rate || pcm.length > 8 * rate)
      throw Error(`Provide 1–4 seconds of speech in ${name}.`);
    return pcm;
  }
  const first = voice("line.wav");
  function delivery(pcm: Buffer, displacement = 0, keep = 1) {
    const signal = Buffer.alloc(2 * rate * (displacement + 5));
    pcm.copy(
      signal,
      (displacement + 0.25) * rate * 2,
      0,
      Math.floor((keep * pcm.length) / 2) * 2,
    );
    return { signal, line: { start: 0.2, end: 0.3 + pcm.length / (2 * rate) } };
  }
  const original = delivery(first);
  const controls: Control[] = [
    {
      id: "correct-words",
      check: "line",
      dimension: "words",
      expected: "pass",
      ...original,
    },
    {
      id: "wrong-words",
      dimension: "words",
      check: "line",
      expected: "fail",
      ...original,
      line: { ...original.line, text: "The next train is here." },
    },
    {
      id: "wrong-language",
      dimension: "language",
      check: "line",
      expected: "fail",
      ...original,
      line: { ...original.line, language: "French" },
    },
  ];
  if (existsSync(path.join(dir, "other.wav")))
    controls.push({
      id: "different-voice",
      check: "speaker",
      expected: "fail",
      ...delivery(voice("other.wav")),
    });
  controls.push(
    {
      id: "late-speech",
      dimension: "late",
      check: "line",
      expected: "fail",
      ...delivery(first, 5),
    },
    {
      id: "truncated-speech",
      dimension: "truncated",
      check: "line",
      expected: "fail",
      ...delivery(first, 0, 0.25),
    },
  );
  return controls;
}

export async function audioControls(dir: string, speechDir?: string) {
  await mkdir(dir, { recursive: true });
  const rows = await measure(
    path.join(dir, "audio-signals.m4a"),
    waveform(),
    true,
  );
  if (speechDir)
    rows.push(
      ...(await measure(
        path.join(dir, "audio-speech.m4a"),
        speech(speechDir),
        false,
      )),
    );
  return rows;
}
