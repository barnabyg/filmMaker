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
  finding: Omit<AudioFinding, "verdict">;
};
const normalize = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();

function compare({ line, finding }: SpeechCheck, output: string) {
  const { result, transcription } = JSON.parse(output);
  if (
    !Array.isArray(transcription) ||
    !transcription.every((s) => typeof s?.text === "string") ||
    typeof result?.language !== "string"
  )
    throw Error();
  const text = transcription
    .map((s) => s.text)
    .join(" ")
    .trim();
  if (!normalize(text)) return "No words recognised. Check for missing speech.";
  const language =
    new Intl.DisplayNames("en", { type: "language" }).of(result.language) ??
    result.language;
  const mismatch = normalize(text) !== normalize(line.text);
  const changed = ![language, result.language].some(
    (value) => normalize(value) === normalize(line.language),
  );
  finding.words = mismatch ? "fail" : "pass";
  finding.language = changed ? "fail" : "pass";
  if (mismatch || changed) finding.kind = "problem";
  else if (finding.kind !== "problem") finding.kind = "pass";
  return `${mismatch ? "Words differ" : "Words match"} · “${text}”. ${changed ? "Possible language change. " : ""}Detected ${language}.`;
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
  const results: string[] = [];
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
    for (const [
      i,
      {
        finding: { start, end },
      },
    ] of checks.entries()) {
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
          file,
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
        results.push(
          compare(
            checks[i],
            await readFile(path.join(cwd, `${name}.json`), "utf8"),
          ),
        );
      } catch {
        results.push(unavailable);
      }
    }
    return { cliSha256, modelSha256, scripted: wrapper };
  } catch {
    // Failed or unsupported transcription must leave the level evidence usable.
  } finally {
    if (cwd) await rm(cwd, { recursive: true, force: true, maxRetries: 5 });
    for (const [i, { finding }] of checks.entries())
      finding.observed += ` ${results[i] ?? unavailable}`;
  }
}
