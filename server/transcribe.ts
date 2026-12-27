import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { Performance } from "../shared/storyboard.ts";
import type { AudioFinding } from "../shared/audio.ts";

const run = promisify(execFile);
async function sha256(file: string) {
  const hash = createHash("sha256");
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest("hex");
}
export type SpeechCheck = {
  line: Performance;
  start: number;
  end: number;
  finding: Omit<AudioFinding, "verdict">;
};
const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();

type Segment = { text: string; offsets?: { from: number; to: number } };
export function compareTranscript(checks: SpeechCheck[], output: string) {
  const {
    result,
    transcription,
  }: { result: { language: string }; transcription: Segment[] } =
    JSON.parse(output);
  if (
    !Array.isArray(transcription) ||
    !transcription.every((s) => typeof s?.text === "string") ||
    typeof result?.language !== "string"
  )
    throw Error();
  const language =
    new Intl.DisplayNames("en", { type: "language" }).of(result.language) ??
    result.language;
  const { start, end } = checks[0];
  const segments = transcription
    .filter((s) => normalize(s.text))
    .map(({ text, offsets }) => {
      if (!offsets) return { text };
      if (
        !Number.isSafeInteger(offsets.from) ||
        !Number.isSafeInteger(offsets.to) ||
        offsets.from < 0 ||
        offsets.from >= offsets.to ||
        offsets.from >= (end - start) * 1000 ||
        offsets.to > (end - start) * 1000 + 50
      )
        throw Error();
      return {
        text,
        located: {
          start: start + offsets.from / 1000,
          end: Math.min(end, start + offsets.to / 1000),
        },
      };
    });
  const overlaps = (
    a: { start: number; end: number },
    b: { start: number; end: number },
  ) => a.start < b.end && b.start < a.end;
  for (const { line, finding } of checks) {
    const phrase = normalize(line.text);
    const planned = checks.filter((c) => normalize(c.line.text) === phrase);
    const exact = segments.filter((s) => normalize(s.text) === phrase);
    const nearby = segments.filter(
      (s) => s.located && overlaps(s.located, finding),
    );
    // A repeated phrase needs a unique planned window for each utterance.
    // An unmatched extra repetition makes attribution unsafe across the shot.
    const duplicate =
      exact.length > planned.length ||
      (exact.length > 1 &&
        exact.some(
          (s) =>
            !s.located ||
            planned.filter((c) => s.located && overlaps(s.located, c.finding))
              .length !== 1,
        ));
    // A unique phrase can be located outside its window unless it belongs
    // to a neighbour. Otherwise report the single utterance in this window.
    const match =
      exact.length === 1 && planned.length === 1
        ? exact[0]
        : nearby.length === 1
          ? nearby[0]
          : checks.length === 1 && segments.length === 1
            ? segments[0]
            : undefined;
    if (
      duplicate ||
      !match ||
      (checks.length > 1 &&
        (!match.located ||
          checks.some(
            (c) =>
              c.finding !== finding &&
              match.located &&
              overlaps(match.located, c.finding),
          )))
    ) {
      finding.observed += " No unique transcript segment for this line.";
      continue;
    }
    const { text, located } = match;
    const mismatch = normalize(text) !== normalize(line.text);
    const changed = ![language, result.language].some(
      (v) => normalize(v) === normalize(line.language),
    );
    finding.words = mismatch ? "fail" : "pass";
    finding.language = changed ? "fail" : "pass";
    finding.located = located;
    // Segment bounds are coarse. Overlap alone never proves timing.
    finding.timing = !located
      ? "inconclusive"
      : !overlaps(located, finding)
        ? "fail"
        : located.start >= finding.start - 0.05 &&
            located.end <= finding.end + 0.05 &&
            finding.activity === "pass"
          ? "pass"
          : "inconclusive";
    if (mismatch || changed || finding.timing === "fail")
      finding.kind = "problem";
    else if (finding.kind !== "problem" && finding.timing === "pass")
      finding.kind = "pass";
    finding.observed +=
      " " +
      (mismatch ? "Words differ" : "Words match") +
      " · “" +
      text.trim() +
      "”. " +
      (changed ? "Possible language change. " : "") +
      "Detected " +
      language +
      ". " +
      (located
        ? "Segment " +
          located.start.toFixed(2) +
          "–" +
          located.end.toFixed(2) +
          " s. "
        : "") +
      "Timing " +
      finding.timing +
      ".";
  }
}

// The administrator chooses a trusted local whisper.cpp CLI and a preinstalled
// model. No URL, model download, project-supplied flags or shell interpolation.
export async function transcribe(file: string, checks: SpeechCheck[]) {
  const { FILMMAKER_WHISPER_CLI: cli, FILMMAKER_WHISPER_MODEL: model } =
    process.env;
  if (!checks.length) return;
  const unavailable =
    !cli && !model
      ? "Local transcription is off."
      : "Local transcription unavailable.";
  const groups = new Map<number, SpeechCheck[]>();
  for (const check of checks) {
    const id = check.finding.shot;
    const group = groups.get(id) ?? [];
    group.push(check);
    groups.set(id, group);
  }
  const shots = [...groups.values()];
  const completed = new Set<number>();
  let cwd: string | undefined;
  try {
    if (!cli || !model || checks.length > 100) return;
    for (const location of [cli, model])
      if (
        !path.isAbsolute(location) ||
        /^[\\/]{2}/.test(location) ||
        !(await stat(location)).isFile()
      )
        return;
    const [cliSha256, modelSha256] = await Promise.all([
      sha256(cli),
      sha256(model),
    ]);
    cwd = await mkdtemp(path.join(path.dirname(file), "listen-"));
    const inputs: string[] = [];
    for (const [i, [{ start, end }]] of shots.entries()) {
      const name = `line-${i}.wav`;
      await run(
        "ffmpeg",
        [
          "-nostdin",
          "-v",
          "error",
          "-xerror",
          "-ss",
          String(Math.max(0, start)),
          "-i",
          path.resolve(file),
          "-t",
          String(end - start),
          "-map",
          "0:a:0",
          "-ar",
          "16000",
          "-ac",
          "1",
          "-c:a",
          "pcm_s16le",
          name,
        ],
        { cwd, windowsHide: true, timeout: 60000 },
      );
      inputs.push(name);
    }
    const args = [
      "--no-gpu",
      "--model",
      model,
      "--language",
      "auto",
      "--output-json",
      ...inputs,
    ];
    const wrapper = cli.endsWith(".mjs");
    await run(
      wrapper ? process.execPath : cli,
      wrapper ? [cli, ...args] : args,
      {
        cwd,
        windowsHide: true,
        timeout: wrapper ? 60000 : 900000,
        maxBuffer: 4 * 1024 * 1024,
      },
    );
    for (const [i, name] of inputs.entries()) {
      try {
        compareTranscript(
          shots[i],
          await readFile(path.join(cwd, `${name}.json`), "utf8"),
        );
        completed.add(i);
      } catch {
        // Preserve the other shots even when one transcript is malformed.
      }
    }
    return { cliSha256, modelSha256, scripted: wrapper };
  } catch {
    // Failed or unsupported transcription must leave the level evidence usable.
  } finally {
    if (cwd) await rm(cwd, { recursive: true, force: true, maxRetries: 5 });
    for (const [i, group] of shots.entries())
      if (!completed.has(i))
        for (const { finding } of group) finding.observed += ` ${unavailable}`;
  }
}
