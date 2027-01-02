import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  type AudioReport,
  type AudioFinding,
  hasSpeech,
  intentionalSilence,
  perspectiveChange,
} from "../shared/audio.ts";
import { cutTimeline, type Cut } from "../shared/film.ts";
import { ticking } from "./ticking.ts";
import { transcribe, type SpeechCheck } from "./transcribe.ts";
import { reviewScore } from "../shared/review-score.ts";

const run = promisify(execFile);
const rate = 16000;
const channels = 2;

// Use both channels independently. Summing them can cancel audible material.
function measure(pcm: Int16Array, start: number, end: number) {
  const from = Math.round(start * rate) * channels;
  const to = Math.round(end * rate) * channels;
  let energy = 0,
    active = 0,
    crossings = 0;
  const block = (rate * channels) / 50;
  for (let i = from; i < to; i += block) {
    let sum = 0;
    const stop = Math.min(to, i + block);
    for (let k = i; k < stop; k++) {
      const x = pcm[k];
      sum += x * x;
      if (k >= from + channels && x >= 0 !== pcm[k - channels] >= 0)
        crossings++;
    }
    // 20 ms blocks above -50 dBFS. Activity does not establish speech.
    if (sum > (stop - i) * 32768 ** 2 * 1e-5) active += stop - i;
    energy += sum;
  }
  const count = Math.max(1, to - from);
  const db = Math.max(
    -96,
    Math.round(10 * Math.log10(energy / count / 32768 ** 2)),
  );
  return {
    db,
    quiet: active === 0,
    coverage: active / count,
    crossings: crossings / count,
  };
}

// Compare periodic components, never assert who spoke. Use the median of
// strongly periodic 40 ms windows, rejecting broadband or weak signals.
function pitch(pcm: Int16Array, from: number, to: number) {
  const estimates: number[] = [];
  const size = rate * 0.04;
  for (let i = 0; i < 9; i++) {
    const start = Math.round(
      rate * (from + ((i + 0.5) * (to - from)) / 9) - size / 2,
    );
    if (start < from * rate || start + size > to * rate) continue;
    let prior = 0;
    for (let lag = 45; lag <= 200; lag++) {
      let total = 0,
        match = 0;
      for (let k = lag; k < size; k++) {
        const a = pcm[(start + k) * channels],
          b = pcm[(start + k - lag) * channels];
        total += a * a + b * b;
        match += a * b;
      }
      const correlation =
        total > 2 * (size - lag) * 200 ** 2 ? (2 * match) / total : 0;
      if (prior > 0.8 && correlation < prior) {
        estimates.push(rate / (lag - 1));
        break;
      }
      prior = correlation;
    }
  }
  if (estimates.length < 3) return;
  estimates.sort((a, b) => a - b);
  return Math.round(estimates[Math.floor(estimates.length / 2)] / 10) * 10;
}

async function decodeTrack(file: string, duration: number, timeout = 180000) {
  if (!(duration > 0 && duration <= 600)) throw Error();
  const { stdout } = await run(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-xerror",
      "-i",
      file,
      "-map",
      "0:a:0",
      "-ar",
      String(rate),
      "-ac",
      String(channels),
      "-f",
      "s16le",
      "pipe:1",
    ],
    {
      encoding: "buffer",
      maxBuffer: 40 * 1024 * 1024,
      timeout,
      windowsHide: true,
    },
  );
  const pcm = new Int16Array(
    stdout.buffer,
    stdout.byteOffset,
    stdout.length / 2,
  );
  if (pcm.length < Math.round(duration * rate) * channels) throw Error();

  return pcm;
}

// Keep a common time base, and partition each shot separately so peaks
// cannot bleed across a cut. Bound the response even on ten-minute films.
export async function waveform(cut: Cut, file: string) {
  const spans = cutTimeline(cut);
  const fps = cut.settings.fps;
  const total = spans.at(-1)?.endFrame ?? 0;
  const pcm = await decodeTrack(file, total / fps);
  const sample = (frame: number) => Math.round((frame * rate) / fps) * channels;
  return spans.map(({ startFrame, endFrame }) => {
    const start = sample(startFrame),
      length = sample(endFrame) - start;
    const bins = Math.ceil(
      (endFrame - startFrame) * Math.min(240 / fps, 16000 / total),
    );
    const peaks: number[] = [];
    let i = start;
    for (let bin = 1; bin <= bins; bin++) {
      const stop = start + Math.round((length * bin) / bins);
      let peak = 0;
      for (; i < stop; i++) peak = Math.max(peak, Math.abs(pcm[i]));
      peaks.push(peak);
    }
    return peaks;
  });
}

export async function assessAudio(
  cut: Cut,
  file: string,
  options?: { waveformOnly: boolean; decodeTimeout?: number },
): Promise<AudioReport> {
  const evidence: Omit<AudioFinding, "verdict">[] = [];
  const checks: SpeechCheck[] = [];
  const voices = new Map<number, number>();
  function report(transcriber?: AudioReport["transcriber"]): AudioReport {
    const findings: AudioFinding[] = evidence.map((f) => ({
      ...f,
      verdict:
        f.kind === "problem"
          ? "fail"
          : f.kind === "pass"
            ? "pass"
            : "inconclusive",
    }));
    return {
      cutId: cut.id,
      ...reviewScore("audio@2", findings),
      findings,
      transcriber,
    };
  }
  const {
    board,
    settings: { fps },
  } = cut;
  const timeline = cutTimeline(cut);
  const duration = (timeline.at(-1)?.endFrame ?? 0) / fps;
  let pcm: Int16Array;
  try {
    pcm = await decodeTrack(file, duration, options?.decodeTimeout);
  } catch {
    evidence.push({
      check: "track",
      shot: 1,
      start: 0,
      end: duration,
      kind: "uncertain",
      expected: "Complete audio track",
      observed:
        "Cannot check the full soundtrack locally. Verify playback and FFmpeg. The limit is ten minutes.",
    });
    return report();
  }
  for (const [i, span] of timeline.entries()) {
    const shot = board.shots[i];
    const start = span.startFrame / fps,
      end = span.endFrame / fps;
    function record(
      check: AudioFinding["check"],
      kind: AudioFinding["kind"],
      expected: string,
      observed: string,
      from = start,
      to = end,
    ): Omit<AudioFinding, "verdict"> {
      const finding = {
        check,
        shot: i + 1,
        start: from,
        end: to,
        kind,
        expected,
        observed,
      };
      evidence.push(finding);
      return finding;
    }
    if (i) {
      const left = measure(
        pcm,
        Math.max(timeline[i - 1].startFrame / fps, start - 0.35),
        start,
      );
      const right = measure(pcm, start, Math.min(end, start + 0.35));
      const levels = `${left.db} → ${right.db} dBFS`;
      const change = perspectiveChange(board.shots[i - 1], shot);
      const jump =
        !(left.quiet && right.quiet) &&
        (left.quiet !== right.quiet || Math.abs(left.db - right.db) >= 10);
      const shift =
        Math.abs(left.crossings - right.crossings) > 0.12 &&
        !left.quiet &&
        !right.quiet;
      record(
        "join",
        change ? "pass" : jump ? "problem" : shift ? "uncertain" : "pass",
        `Join ${i}–${i + 1}`,
        `${change ? "Planned change" : jump ? "Level jump" : shift ? "Possible ambience change (different frequency content)" : "Similar edge levels"}. ${levels}.`,
        start,
        start,
      );
    }
    const whole = measure(pcm, start, end);
    const lines =
      board.brief.performances
        ?.filter((line) => "start" in line)
        .filter((line) => line.shotId === shot.id) ?? [];
    if (i && perspectiveChange(board.shots[i - 1], shot)) voices.clear();
    if (intentionalSilence(shot))
      record(
        "silence",
        whole.quiet ? "pass" : "problem",
        shot.sound,
        whole.quiet
          ? "Silence confirmed."
          : `Unexpected sound at ${whole.db} dBFS.`,
      );
    else {
      const required = shot.sound.trim() && shot.sound !== "Silent Wan";
      const cue = record(
        "cue",
        required ? (whole.quiet ? "problem" : "uncertain") : "info",
        shot.sound || "Soundtrack",
        whole.quiet
          ? required
            ? "Missing cue. Selected interval is silent."
            : "Silent interval."
          : `${whole.db} dBFS. Verify ambience and sound cues by ear.`,
      );
      if (/\btick(?:s|ing)?\b/i.test(shot.sound)) {
        const rhythm = ticking(pcm, rate, start, end);
        cue.rhythm = rhythm;
        if (
          rhythm.seconds.length ||
          !whole.quiet ||
          rhythm.verdict === "inconclusive"
        ) {
          cue.kind = "uncertain";
          cue.observed = `${whole.db} dBFS. ${rhythm.seconds.length} short transients. ${rhythm.period ? `Regular spacing of ${rhythm.period} s.` : "Regular ticking unconfirmed."} Source unverified.`;
        }
      }
    }
    if (!lines.length && hasSpeech(board, shot))
      record(
        "line",
        whole.quiet ? "problem" : "uncertain",
        shot.dialogue.trim() || "Dialogue in the shot prompt",
        whole.quiet
          ? "Missing dialogue. Silent shot."
          : "No line timings. Verify words and speakers by ear.",
      );
    for (const line of lines) {
      const origin = start - span.sourceStart / fps;
      const from = origin + line.start,
        to = origin + line.end;
      const expected = `${line.speaker} (S${line.voice}${line.offScreen ? ", off-screen" : ""}) · ${line.language} · “${line.text}”`;
      if (from < start - 1e-6 || to > end + 1e-6) {
        record(
          "line",
          "problem",
          expected,
          "Line falls outside this selection. Check for truncated speech.",
        );
        continue;
      }
      const window = measure(pcm, from, to);
      const problem = window.quiet
        ? "Missing line. This interval is silent."
        : window.coverage < 0.4
          ? "Possibly truncated. Little sound in the planned interval."
          : "";
      const finding = record(
        "line",
        problem ? "problem" : "uncertain",
        expected,
        `${problem} ${window.db} dBFS.`,
        from,
        to,
      );
      finding.activity = problem ? "fail" : "pass";
      checks.push({ line, finding, start, end });
      if (!whole.quiet) {
        const hz = pitch(pcm, from, to);
        const previous = voices.get(line.voice);
        const changed =
          hz && previous && Math.abs(Math.log2(hz / previous)) > 0.65;
        record(
          "speaker",
          "uncertain",
          expected,
          changed
            ? `Possible speaker change. Estimated pitch shifted from about ${previous} to ${hz} Hz. Background sound or delivery can also cause this. Verify the speaker.`
            : "Verify the speaker. Pitch and recognised words cannot confirm identity.",
          from,
          to,
        );
        if (hz) voices.set(line.voice, hz);
      }
    }
  }
  return report(
    options?.waveformOnly ? undefined : await transcribe(file, checks),
  );
}
