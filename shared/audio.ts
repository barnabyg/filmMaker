import type { Shot, Storyboard } from "./storyboard.ts";
import { availableFrames, cutTimeline, type Cut } from "./film.ts";
import type { Media } from "./types.ts";

export type AudioEdit = {
  gain: number;
  fade: "none" | "in" | "out" | "both";
  carryFrom?: string;
  mute?: boolean;
};

// Only use uninterrupted, unused material immediately after the donor's
// selected interval. Never overwrite an existing track or bridge a scene break.
export function ambienceSource(
  cut: Cut,
  index: number,
  donor?: Media,
  target?: Media,
) {
  const shot = cut.board.shots[index];
  const previous = cut.board.shots[index - 1];
  if (
    !previous ||
    !target ||
    target.streams.includes("audio") ||
    !donor?.streams.includes("audio") ||
    hasSpeech(cut.board, shot) ||
    hasSpeech(cut.board, previous) ||
    perspectiveChange(previous, shot) ||
    /non_diegetic_music:\s*(?!\s*none\b)\S/i.test(previous.prompt)
  )
    return;
  const timeline = cutTimeline(cut);
  const start = timeline[index - 1].sourceEnd;
  const end = start + timeline[index].endFrame - timeline[index].startFrame;
  if (end > availableFrames(donor, cut.settings.fps)) return;
  return { id: previous.id, start, end };
}

export function hasSpeech(board: Storyboard, shot: Shot) {
  return Boolean(
    shot.dialogue.trim() ||
      /<d>/i.test(shot.prompt) ||
      board.brief.performances?.some((line) => line.shotId === shot.id),
  );
}

export type AudioVerdict = "pass" | "fail" | "inconclusive";
export type AudioFinding = {
  check: "join" | "silence" | "cue" | "line" | "speaker" | "track";
  verdict: AudioVerdict;
  shot: number;
  start: number;
  end: number;
  expected: string;
  observed: string;
  activity?: AudioVerdict;
  words?: AudioVerdict;
  language?: AudioVerdict;
  kind: "problem" | "uncertain" | "info" | "pass";
};
export type AudioReport = {
  cutId: number;
  score: { verdict: AudioVerdict; evaluator: string };
  transcriber?: {
    cliSha256: string;
    modelSha256: string;
    scripted: boolean;
  };
  status: "needs-attention" | "scored";
  findings: AudioFinding[];
};

export function intentionalSilence(shot: Shot) {
  return /^(?:(?:intentional|complete|deliberate|total)\s+)?silence[.!]?$/i.test(
    shot.sound.trim(),
  );
}

export function perspectiveChange(a: Shot, b: Shot) {
  return (
    a.scene !== b.scene ||
    intentionalSilence(a) ||
    intentionalSilence(b) ||
    /\b(?:new scene|time jump|change (?:of|in) perspective|perspective (?:change|shift)|sound (?:cut|shift)|cut to (?:interior|exterior))\b/i.test(
      b.continuity,
    )
  );
}
