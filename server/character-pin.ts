import { randomUUID } from "node:crypto";
import {
  changedPortraits,
  type CharacterPin,
} from "../shared/character-pin.ts";
import type { CastMember } from "../shared/storyboard.ts";
import { characters } from "./studio-library.ts";
import { pinImages } from "./film-media.ts";
import { importVoice } from "./voices.ts";
import { readMedia } from "./studio-media.ts";
import { db } from "./store.ts";
import { InputError } from "./http.ts";

// The film may reuse these defaults after overriding or clearing either medium.
db.exec(
  "CREATE TABLE IF NOT EXISTS character_pins(id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, record TEXT NOT NULL)",
);

export function storePin(
  projectId: string,
  data: Omit<CharacterPin, "pinId">,
): CharacterPin {
  const pin = { ...data, pinId: randomUUID() };
  db.prepare("INSERT INTO character_pins VALUES(?,?,?)").run(
    pin.pinId,
    projectId,
    JSON.stringify(pin),
  );
  return pin;
}

export function characterPin(
  projectId: string | undefined,
  pinId: unknown,
): CharacterPin {
  const row =
    projectId &&
    typeof pinId === "string" &&
    db
      .prepare("SELECT record FROM character_pins WHERE project_id=? AND id=?")
      .get(projectId, pinId);
  if (!row) throw new InputError("Choose a Character for this film.");
  return JSON.parse(String(row.record));
}

export async function selectCharacter(
  projectId: string,
  selection: Record<string, unknown>,
): Promise<CastMember> {
  const character = characters().find(
    (c) => c.id === selection.id && c.revisionId === selection.revisionId,
  );
  if (!character)
    throw new InputError(
      "Character unavailable or changed. Reopen Cast to refresh.",
    );
  const prior =
    selection.pinId === undefined
      ? undefined
      : characterPin(projectId, selection.pinId);
  if (prior && prior.id !== character.id)
    throw new InputError("Choose the same Character to update.");
  const { images, ...details } = character;
  const keepPortraits = prior && selection.update === "voice";
  const identity =
    keepPortraits && changedPortraits(prior, character) ? prior : details;
  const keepVoice =
    prior &&
    (selection.update === "portraits" ||
      prior.voice?.revisionId === details.voice?.revisionId);
  const portraits = keepPortraits
    ? prior.portraits
    : await pinImages(
        projectId,
        images,
        undefined,
        prior?.portraits,
        selection.retain,
      );
  const defaultPortraitId = keepPortraits
    ? prior.defaultPortraitId
    : portraits.find((p) => p.studioId === images.defaultId)?.id;
  const recording = details.voice?.recording;
  const voiceReference = keepVoice
    ? prior.voiceReference
    : recording
      ? await importVoice(
          projectId,
          recording.filename,
          Buffer.from(readMedia(recording.sha256)),
        )
      : undefined;
  return {
    id: randomUUID(),
    name: identity.name,
    appearance: identity.appearance,
    costume: identity.costume,
    portraitIds: portraits.map((p) => p.id),
    defaultPortraitId,
    voiceReference,
    character: storePin(projectId, {
      ...identity,
      voice: keepVoice ? prior.voice : details.voice,
      portraitRevisionId: keepPortraits
        ? prior.portraitRevisionId
        : images.revisionId,
      portraits,
      defaultPortraitId,
      voiceReference,
    }),
  };
}
