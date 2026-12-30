import type { CharacterDetails, StudioRevision } from "./studio-library.ts";
import type { VoiceReference } from "./voice-reference.ts";
import type { PinnedImage } from "./film-media.ts";

export interface CharacterPin extends StudioRevision, CharacterDetails {
  pinId: string;
  portraits: PinnedImage[];
  portraitRevisionId: string | null;
  defaultPortraitId?: string;
  voiceReference?: VoiceReference;
}
