import { portableFilename } from "./studio-decode.ts";
import { randomUUID } from "node:crypto";
import { writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { StudioVoice } from "../shared/studio-library.ts";
import { maxVoiceMiB } from "../shared/voice-reference.ts";
import { InputError } from "./http.ts";
import { db } from "./store.ts";
import { storeMedia } from "./studio-media.ts";
import { decodeRecording, recordingFormat } from "./voices.ts";

function currentVoice(id: unknown): StudioVoice | undefined {
  if (typeof id !== "string") return;
  const row = db
    .prepare(`SELECT json_extract(details,'$.voice') AS voice FROM studio_entries
    JOIN studio_revisions ON current_revision=revision_id WHERE id=? AND kind='character'`)
    .get(id);
  if (row?.voice) return JSON.parse(String(row.voice));
}

export function voiceHistory(id: string): StudioVoice[] {
  const versions = new Map<string, StudioVoice>();
  for (const row of db
    .prepare(
      `SELECT json_extract(details,'$.voice') AS voice FROM studio_revisions WHERE entry_id=? ORDER BY rowid`,
    )
    .iterate(id)) {
    if (!row.voice) continue;
    const voice: StudioVoice = JSON.parse(String(row.voice));
    versions.set(voice.revisionId, voice);
  }
  return [...versions.values()];
}

// Finish asynchronous decoding before starting the Character transaction.
export async function prepareVoice(id: unknown, change: unknown) {
  const current = currentVoice(id);
  if (change === undefined) return () => current;
  const revision = {
    id: current?.id ?? randomUUID(),
    revisionId: randomUUID(),
    parentId: current?.revisionId ?? null,
  };
  if (change === null) return () => (current?.recording ? revision : current);
  if (typeof change === "string" && typeof id === "string") {
    const previous = voiceHistory(id).find((v) => v.revisionId === change);
    if (!previous?.recording)
      throw new InputError("Choose a previous recording for this Character.");
    return () => ({ ...revision, recording: previous.recording });
  }
  if (
    !change ||
    typeof change !== "object" ||
    !("filename" in change) ||
    typeof change.filename !== "string" ||
    !portableFilename(change.filename) ||
    !("base64" in change) ||
    typeof change.base64 !== "string"
  )
    throw new InputError("Choose a WAV or MP3 file.");
  const { filename, base64 } = change;
  const format = recordingFormat(filename);
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length) throw new InputError("The recording is empty.");
  if (bytes.length > maxVoiceMiB * 1024 * 1024)
    throw new InputError(`Choose a recording up to ${maxVoiceMiB} MiB.`);
  if (bytes.toString("base64") !== base64)
    throw new InputError("Incomplete recording. Upload the file again.");
  const file = path.join(tmpdir(), `filmmaker-${randomUUID()}.${format}`);
  let duration: number;
  try {
    await writeFile(file, bytes, { flag: "wx" });
    duration = await decodeRecording(file, format);
  } finally {
    await rm(file, { force: true });
  }
  return (): StudioVoice => ({
    ...revision,
    recording: {
      ...storeMedia(
        filename,
        format === "wav" ? "audio/wav" : "audio/mpeg",
        bytes,
      ),
      duration,
    },
  });
}
