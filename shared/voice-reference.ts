import { h3Profile, voiceLimitMessage } from "./h3.ts";
import { shotMembers, type CastInput } from "./cast.ts";
import type { Storyboard, Shot } from "./storyboard.ts";

export interface VoiceReference {
  id: string;
  name: string;
  mime: "audio/wav" | "audio/mpeg";
  duration: number;
  sha256: string;
}
export const maxVoiceSeconds = 30;
export const maxVoiceMiB = 16;

export interface VoiceBinding {
  memberId: string;
  name: string;
  voice: number;
  asset: VoiceReference;
  offScreen: boolean;
}
// The order sets the audio slots. Re-uploading identical bytes keeps the same input.
export function voiceInputs(voices?: VoiceBinding[]) {
  return voices?.map(({ memberId, name, voice, asset, offScreen }) => [
    memberId,
    name,
    voice,
    asset.sha256,
    offScreen,
  ]);
}
export function resolveVoices(board: Storyboard, shot: Shot) {
  const members = shotMembers(board.cast ?? [], shot);
  const voices = new Map<string, VoiceBinding>();
  for (const line of board.brief.performances ?? []) {
    if (line.shotId !== shot.id || !line.memberId) continue;
    const person = members.find((m) => m.id === line.memberId);
    if (!person?.voiceReference) continue;
    const prior = voices.get(person.id);
    if (prior) {
      prior.offScreen &&= line.offScreen;
      continue;
    }
    voices.set(person.id, {
      memberId: person.id,
      name: person.name,
      voice: line.voice,
      asset: person.voiceReference,
      offScreen: line.offScreen,
    });
  }
  return voices.size ? [...voices.values()] : undefined;
}
export function voiceIssue(
  board: Storyboard,
  shot: Shot,
  voices?: VoiceBinding[],
) {
  if (!voices?.length) return;
  if (voices.length > h3Profile.maxVoices)
    return `${voiceLimitMessage} This shot uses recordings for ${voices.map((v) => v.name).join(", ")}. Split the shot or remove a recording in Cast.`;
  for (const v of voices) {
    const shared = board.brief.performances?.find(
      (line) =>
        line.shotId === shot.id &&
        line.memberId &&
        line.memberId !== v.memberId &&
        line.voice === v.voice,
    );
    if (shared) {
      const other = board.cast?.find((m) => m.id === shared.memberId);
      return `${v.name} and ${other?.name ?? shared.speaker} share voice cue S${v.voice}. Relink the line or assign distinct voice numbers and plan timed beats again.`;
    }
    const conflict = board.brief.performances?.find(
      (line) =>
        line.shotId === shot.id &&
        line.memberId === v.memberId &&
        line.voice !== v.voice,
    );
    if (conflict)
      return `${v.name} has conflicting voice cues S${v.voice} and S${conflict.voice}. Relink the line or plan timed beats again.`;
  }
}
export function voiceLabel(v: VoiceBinding, i: number) {
  return `${v.name} · S${v.voice} · <Audio ${i + 1}> · ${v.asset.name} · ${v.asset.sha256.slice(0, 12)}`;
}

export function voicePrompt(
  prompt: string,
  voices?: VoiceBinding[],
  cast?: CastInput[],
) {
  if (!voices?.length) return prompt;
  const definitions = voices
    .map((v, i) => {
      const picture = cast?.find((p) => p.memberId === v.memberId)?.picture;
      const subject = v.offScreen
        ? `off-screen ${v.name}`
        : picture === undefined
          ? v.name
          : `<Subject ${picture + 1}>`;
      return `<Audio ${i + 1}> is the voice-timbre reference for ${subject} (S${v.voice}).`;
    })
    .join("\n");
  const retention = voices
    .map(
      (v, i) =>
        `<Audio ${i + 1}>: reference - retain only the vocal timbre for S${v.voice}. Perform the scripted words in the specified language. Do not copy the sample's words or background sounds.`,
    )
    .join("\n");
  const audio = voices
    .map((v, i) => `Use <Audio ${i + 1}> for S${v.voice}'s vocal timbre.`)
    .join(" ");
  if (
    prompt.includes("\n\nsummary: [reference generation]") &&
    prompt.includes("retention_analysis:") &&
    prompt.includes("overall_soundscape:")
  )
    return prompt
      .replace(
        "\n\nsummary: [reference generation]",
        () =>
          "\n" +
          definitions +
          "\n\nsummary: [reference generation + audio reference] " +
          audio,
      )
      .replace(
        "retention_analysis:",
        () => `retention_analysis:\n${retention}`,
      );
  return `subject_definitions:\n${definitions}\n\nsummary: [reference generation + audio reference] ${audio}\n\nretention_analysis:\n${retention}\n\ndetailed_description:\n${prompt}\n\noverall_soundscape: Follow the ambience and effects of the scene.\n\nnon_diegetic_music: None.`;
}
