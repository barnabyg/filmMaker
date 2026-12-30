import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import type { IncomingMessage } from "node:http";
import path from "node:path";
import {
  maxVoiceMiB,
  maxVoiceSeconds,
  type VoiceReference,
} from "../shared/voice-reference.ts";
import { db, library } from "./store.ts";
import { InputError } from "./http.ts";

db.exec(
  "CREATE TABLE IF NOT EXISTS voice_assets(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,record TEXT NOT NULL)",
);

export function projectVoice(
  projectId: string,
  id: string,
): VoiceReference | undefined {
  const row = db
    .prepare("SELECT record FROM voice_assets WHERE project_id=? AND id=?")
    .get(projectId, id);
  return row && JSON.parse(String(row.record));
}

export function voicePath(projectId: string, asset: VoiceReference) {
  return path.join(
    library,
    projectId,
    "voices",
    asset.id + (asset.mime === "audio/wav" ? ".wav" : ".mp3"),
  );
}

const run = promisify(execFile);
export function recordingFormat(name: unknown) {
  if (
    typeof name !== "string" ||
    name.length > 255 ||
    !/\.(wav|mp3)$/i.test(name)
  )
    throw new InputError(
      "Choose a WAV or MP3 file with a name up to 255 characters.",
    );
  return name.toLowerCase().endsWith(".wav") ? "wav" : "mp3";
}

export async function decodeRecording(file: string, format: string) {
  const rate = 16000;
  const options = { windowsHide: true, timeout: 60000 };
  const input = [
    "-v",
    "error",
    "-protocol_whitelist",
    "file",
    "-format_whitelist",
    format,
  ];
  try {
    const { stdout: codec } = await run(
      "ffprobe",
      [
        ...input,
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=codec_name",
        "-of",
        "csv=p=0",
        file,
      ],
      options,
    );
    if (format === "mp3" ? codec.trim() !== "mp3" : !codec.startsWith("pcm_"))
      throw new InputError("Choose a PCM WAV or MP3 recording.");
    // Count decoded mono samples instead of trusting container duration metadata.
    const { stdout, stderr } = await run(
      "ffmpeg",
      [
        "-nostdin",
        "-xerror",
        ...input,
        "-i",
        file,
        "-map",
        "0:a:0",
        "-ar",
        String(rate),
        "-ac",
        "1",
        "-t",
        String(maxVoiceSeconds + 1),
        "-f",
        "s16le",
        "pipe:1",
      ],
      {
        ...options,
        encoding: "buffer",
        maxBuffer: (maxVoiceSeconds + 2) * rate * 2,
      },
    );
    if (!stdout.length || stderr.length) throw new Error("Decode failed");
    const duration = stdout.length / (2 * rate);
    if (duration > maxVoiceSeconds)
      throw new InputError(
        `Choose a recording up to ${maxVoiceSeconds} seconds long.`,
      );
    return duration;
  } catch (error) {
    if (error instanceof InputError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      throw new InputError(
        "Install FFmpeg and ffprobe to validate recordings.",
      );
    throw new InputError(
      "Could not decode this recording. Choose a playable PCM WAV or MP3 file.",
    );
  }
}

export async function uploadVoice(
  projectId: string,
  name: string | undefined,
  req: IncomingMessage,
) {
  const format = recordingFormat(name);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxVoiceMiB * 1024 * 1024)
      throw new InputError(`Choose a recording up to ${maxVoiceMiB} MiB.`);
    chunks.push(chunk);
  }
  if (!size) throw new InputError("The recording is empty.");
  return importVoice(projectId, name ?? "", Buffer.concat(chunks), format);
}

export async function importVoice(
  projectId: string,
  name: string,
  bytes: Buffer,
  format = recordingFormat(name),
) {
  const voice: VoiceReference = {
    id: randomUUID(),
    name,
    mime: format === "wav" ? "audio/wav" : "audio/mpeg",
    duration: 0,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
  const file = voicePath(projectId, voice);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes, { flag: "wx" });
  try {
    voice.duration = await decodeRecording(file, format);
    db.prepare(
      "INSERT INTO voice_assets(id,project_id,record) VALUES(?,?,?)",
    ).run(voice.id, projectId, JSON.stringify(voice));
  } catch (error) {
    await rm(file, { force: true });
    throw error;
  }
  return voice;
}
