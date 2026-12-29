export interface VoiceReference {
  id: string;
  name: string;
  mime: "audio/wav" | "audio/mpeg";
  duration: number;
  sha256: string;
}
export const maxVoiceSeconds = 30;
export const maxVoiceMiB = 16;
