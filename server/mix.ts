import type { Cut } from "../shared/film.ts";
import {
  hasSpeech,
  intentionalSilence,
  ambienceSource,
} from "../shared/audio.ts";
import { findTake } from "./takes.ts";
import { InputError } from "./http.ts";

export function editMix(cut: Cut, data: Record<string, unknown>): Cut["mix"] {
  const shot = cut.board.shots.find((s) => s.id === data.shotId);
  if (!shot) throw new InputError("Select a shot to adjust.");
  const mix = { ...cut.mix };
  const { gain, fade } = data;
  if (data.reset === true) {
    delete mix[shot.id];
    return mix;
  }
  const speech = hasSpeech(cut.board, shot);
  if (data.mute === true && !speech && intentionalSilence(shot))
    return { ...mix, [shot.id]: { gain: 0, fade: "none", mute: true } };
  if (
    intentionalSilence(shot) ||
    typeof gain !== "number" ||
    !Number.isInteger(gain) ||
    gain < (speech ? -3 : -12) ||
    gain > (speech ? 3 : 6) ||
    (fade !== "none" &&
      (speech || (fade !== "in" && fade !== "out" && fade !== "both")))
  )
    throw new InputError(
      "Check the gain and fades. Protect dialogue and intentional silence.",
    );
  const index = cut.board.shots.indexOf(shot);
  let carryFrom: string | undefined;
  if (data.carry === true) {
    const donor = index > 0 ? findTake(cut.takeIds[index - 1]) : undefined;
    carryFrom = ambienceSource(
      cut,
      index,
      donor?.media,
      findTake(cut.takeIds[index])?.media,
    )?.id;
    if (!carryFrom)
      throw new InputError("No suitable continuous ambience for this shot.");
  }
  return { ...mix, [shot.id]: { gain, fade, carryFrom } };
}

export function mixFilters(cut: Cut, index: number, samples: number) {
  const shot = cut.board.shots[index];
  if (!cut.mix || !Object.hasOwn(cut.mix, shot.id)) return [];
  if (intentionalSilence(shot))
    return cut.mix[shot.id].mute && !hasSpeech(cut.board, shot)
      ? ["volume=0"]
      : [];
  const { gain, fade } = cut.mix[shot.id];
  const filters: string[] = [];
  const speech = hasSpeech(cut.board, shot);
  const db = speech ? Math.min(3, Math.max(-3, gain)) : gain;
  if (db) filters.push(`volume=${db}dB`);
  if (db > 0) filters.push("alimiter=limit=0.94:level=false:latency=true");
  // At most 80 ms per edge, even on a single-frame trim.
  const n = Math.min(3840, Math.floor(samples / 2));
  if (!speech && (fade === "in" || fade === "both"))
    filters.push(`afade=t=in:ns=${n}`);
  if (!speech && (fade === "out" || fade === "both"))
    filters.push(`afade=t=out:ss=${samples - n}:ns=${n}`);
  return filters;
}
