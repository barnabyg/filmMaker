import { useState, useEffect, useId } from "react";
import { maxVoiceMiB, maxVoiceSeconds } from "../shared/voice-reference.ts";
import { api } from "./api.ts";
import type { Character, StudioVoice } from "../shared/studio-library.ts";

export type VoiceDraft = File | StudioVoice | null | undefined;
export async function voiceChange(file: VoiceDraft) {
  if (file === null) return null;
  if (!(file instanceof File)) return file?.revisionId;
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () =>
      reject(new Error("Could not read the recording. Choose the file again."));
    reader.readAsDataURL(file);
  });
  return { filename: file.name, base64 };
}

export function CharacterVoice({
  character,
  draft,
  onChange,
  disabled,
}: {
  character?: Character;
  draft: VoiceDraft;
  onChange: (file: VoiceDraft) => void;
  disabled: boolean;
}) {
  const file = draft instanceof File ? draft : undefined;
  const hint = useId();
  const [history, setHistory] = useState<StudioVoice[]>([]);
  const id = character?.voice && character.id;
  useEffect(() => {
    if (id)
      api<StudioVoice[]>(`/api/characters/${id}/voices`)
        .then(setHistory)
        .catch((error) => setError(error.message));
  }, [id]);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const saved = (
    draft instanceof File || draft === undefined ? character?.voice : draft
  )?.recording;
  useEffect(() => {
    if (!file) return;
    const src = URL.createObjectURL(file);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return (
    <fieldset disabled={disabled}>
      <legend>Voice reference</legend>
      <label>
        {file || saved ? "Replace" : "Upload"} voice reference
        <input
          type="file"
          aria-describedby={hint}
          accept=".wav,.mp3"
          onChange={(e) => {
            const next = e.target.files?.[0];
            e.target.value = "";
            if (!next) return;
            if (next.size > maxVoiceMiB * 1024 * 1024) {
              onChange(undefined);
              return setError(`Choose a recording up to ${maxVoiceMiB} MiB.`);
            }
            setError("");
            onChange(next);
          }}
        />
      </label>
      <small id={hint}>
        H3 video prompts use this recording to match the speaker’s voice. The
        script supplies the words. Portrait generation ignores audio. PCM WAV or
        MP3 up to {maxVoiceSeconds} seconds and {maxVoiceMiB} MiB. Save
        Character to validate and keep this recording.
      </small>
      {error && <p role="alert">{error}</p>}
      {draft === null && (
        <p>
          Save Character to remove the voice. Earlier recordings will remain
          available.
        </p>
      )}
      {file && url && (
        <div>
          <p>{file.name} · Unsaved</p>
          <audio aria-label="Voice preview" controls src={url}>
            <track kind="captions" />
          </audio>
        </div>
      )}
      {saved && (
        <div>
          <p>
            {saved.filename} · {saved.duration.toFixed(1)} s
          </p>
          <audio
            aria-label={file ? "Saved voice" : "Voice preview"}
            controls
            preload="none"
            src={`/api/studio-media/${saved.sha256}`}
          >
            <track kind="captions" />
          </audio>
        </div>
      )}
      <div className="studio-actions">
        {saved && (
          <button type="button" onClick={() => onChange(null)}>
            Remove voice reference
          </button>
        )}
        {draft !== undefined && (
          <button
            type="button"
            onClick={() => {
              setError("");
              onChange(undefined);
            }}
          >
            Undo voice change
          </button>
        )}
      </div>
      {history.map(
        (version, index) =>
          version.recording &&
          version.revisionId !== character?.voice?.revisionId && (
            <button
              type="button"
              key={version.revisionId}
              onClick={() => onChange(version)}
            >
              Restore {version.recording.filename} · version {index + 1}
            </button>
          ),
      )}
    </fieldset>
  );
}
