import type {
  Character,
  CharacterDetails,
  StudioRevision,
} from "./studio-library.ts";
import type { VoiceReference } from "./voice-reference.ts";
import type { PinnedImage } from "./film-media.ts";

export function changedPortraits(pin: CharacterPin, latest: Character) {
  return (
    pin.portraitRevisionId !== latest.images.revisionId ||
    pin.name !== latest.name ||
    pin.costume !== latest.costume ||
    pin.appearance !== latest.appearance ||
    pin.notes !== latest.notes
  );
}

export interface CharacterPin extends StudioRevision, CharacterDetails {
  candidate?: boolean;
  pinId: string;
  portraits: PinnedImage[];
  portraitRevisionId: string | null;
  defaultPortraitId?: string;
  voiceReference?: VoiceReference;
}
