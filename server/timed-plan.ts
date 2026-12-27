import { cutTimeline, defaultExport } from "../shared/film.ts";
import { h3Profile } from "../shared/h3.ts";
import { effectiveInputs } from "../shared/production.ts";
import {
  planningProfiles,
  shotValidation,
  blankShot,
  type Storyboard,
  type Shot,
} from "../shared/storyboard.ts";
import { parseFacts, StoryboardError } from "./storyboard.ts";
import { continuity, type Fact } from "../shared/continuity.ts";
import type { Speech } from "./sound-plan.ts";
import type { Picture } from "./references.ts";
import type { Binding } from "../shared/production.ts";
import { readPictures } from "./picture-plan.ts";
import { minimum, type Moment } from "./staging.ts";
import type { Visibility } from "./visibility.ts";

export interface Beat {
  moment?: Moment;
  window?: { start: number; end: number };
  visibility?: Visibility;
  pictures?: Picture[];
  references?: Binding[];
  scene?: string;
  continuePrevious?: boolean;
  state: Fact[];
  conditions: Fact[];
  speech?: Speech[];
  ambience: string;
  silence: boolean;
  shot: number;
  profile: string;
  action: string;
  duration: number;
  startFrame: number;
  endFrame: number;
}

export type Expansion = {
  facts: string;
  beats: Beat[];
  fps: number;
  previous?: Shot;
  next?: Beat;
  correction?: { prompt: string; action: string };
};

function actionText(value: unknown, shot: number) {
  if (typeof value !== "string" || !value.trim() || value.length > 1000)
    throw new StoryboardError(`Specify a visible action for shot ${shot}.`);
  return value.trim();
}

export function allocateBeats(
  board: Storyboard,
  fps: number,
  outline: unknown,
  prepareReferences = false,
  moments?: Moment[],
) {
  if (
    !outline ||
    typeof outline !== "object" ||
    !("facts" in outline) ||
    typeof outline.facts !== "string" ||
    !("beats" in outline) ||
    !Array.isArray(outline.beats) ||
    !outline.beats.length ||
    outline.beats.length > 200
  )
    throw new StoryboardError(
      "Return shared facts and an ordered outline of 1–200 beats including the ending.",
    );
  const beats: Beat[] = outline.beats.map((item, i) => {
    const original = board.shots[i];
    const locked = original?.locked;
    const profile = locked
      ? effectiveInputs(board, original).profile
      : item?.profile;
    const p = planningProfiles.find((p) => p.id === profile);
    const duration = locked ? original.duration : item?.duration;
    if (
      !p ||
      typeof duration !== "number" ||
      !Number.isFinite(duration) ||
      duration <= 0
    )
      throw new StoryboardError(
        `Shot ${i + 1} needs a supported workflow and duration.`,
      );
    const seconds = locked
      ? duration
      : Math.max(
          p.min,
          minimum(moments?.[i]),
          Math.min(p.max, Math.round(duration * p.fps) / p.fps),
        );
    return {
      ...(prepareReferences &&
        !locked &&
        readPictures(board, profile, i + 1, item)),
      state: locked ? (original.state?.facts ?? []) : parseFacts(item.state),
      conditions: [],
      shot: i + 1,
      ambience: typeof item.ambience === "string" ? item.ambience.trim() : "",
      silence: item.silence === true,
      profile,
      action: actionText(item?.action, i + 1),
      duration: seconds,
      startFrame: 0,
      endFrame: 0,
    };
  });
  if (board.shots.some((s, i) => s.locked && !beats[i]))
    throw new StoryboardError(
      "The outline omits a locked shot. Preserve its position or unlock it.",
    );

  const target = Math.round(board.brief.runtime * fps);
  const conditions = continuity(beats.map((beat) => beat.state));
  for (const [i, beat] of beats.entries()) {
    const result = conditions[i];
    if (result.issue)
      throw new StoryboardError(
        `Shot ${i + 1}: ${result.issue} Clarify the scenario and retry.`,
      );
    beat.conditions = result.conditions;
  }
  let seconds = beats.reduce((sum, b) => sum + b.duration, 0);
  // Correct the fewest trailing intervals we can before writing any prompts.
  for (
    let i = beats.length - 1;
    i >= 0 && Math.abs(Math.round(seconds * fps) - target) > 1;
    i--
  ) {
    if (board.shots[i]?.locked) continue;
    const beat = beats[i];
    const profile = planningProfiles.find((p) => p.id === beat.profile);
    if (!profile) throw new StoryboardError("Choose a supported workflow.");
    const desired = beat.duration + target / fps - seconds;
    const adjusted = Math.max(
      profile.min,
      minimum(moments?.[i]),
      Math.min(profile.max, Math.round(desired * profile.fps) / profile.fps),
    );
    seconds += adjusted - beat.duration;
    beat.duration = adjusted;
  }
  const shots = beats.map((beat) => ({
    ...blankShot(),
    duration: beat.duration,
  }));
  const timeline = cutTimeline({
    board: { ...board, shots },
    settings: { ...defaultExport, fps },
  });
  for (const [i, interval] of timeline.entries()) {
    const beat = beats[i];
    const original = board.shots[i];
    if (original?.locked) {
      const problem = shotValidation(
        { ...original, profile: beat.profile },
        interval.frames,
      );
      if (problem)
        throw new StoryboardError(`Unlock shot ${i + 1}. ${problem.message}`);
    }
    if (interval.frames < 1)
      throw new StoryboardError(
        `Shot ${i + 1} is too short to show at ${fps} fps. Increase its duration.`,
      );
    beat.startFrame = interval.startFrame;
    beat.endFrame = interval.endFrame;
  }
  const actual = beats.at(-1)?.endFrame;
  if (actual === undefined || Math.abs(actual - target) > 1)
    throw new StoryboardError(
      `The outline gives ${actual} frames at ${fps} fps. Change the number of beats to fit ${target} frames while preserving locked shots.`,
    );
  return { facts: outline.facts, beats };
}

export function missingActions(value: unknown, shots: Shot[], beats: Beat[]) {
  if (
    !value ||
    typeof value !== "object" ||
    !("issues" in value) ||
    !Array.isArray(value.issues)
  )
    throw new StoryboardError(
      "The planner could not verify the actions and ending. Retry guided planning.",
    );
  const missing = new Map<number, string>();
  for (const issue of value.issues) {
    if (
      !Number.isInteger(issue?.shot) ||
      !shots[issue.shot - 1] ||
      missing.has(issue.shot)
    )
      throw new StoryboardError("Return one correction per affected shot.");
    missing.set(issue.shot, actionText(issue.action, issue.shot));
  }
  // A semantic match must cite the staged action itself. Neither a summary,
  // inherited condition nor an empty list of issues is proof of coverage.
  const coverage =
    "coverage" in value && Array.isArray(value.coverage) ? value.coverage : [];
  for (const [i, shot] of shots.entries()) {
    if (
      shot.locked ||
      missing.has(i + 1) ||
      containsAction(shot, beats[i].action)
    )
      continue;
    const supported = coverage.some(
      (c) =>
        c?.shot === i + 1 &&
        typeof c.evidence === "string" &&
        (c.evidence.match(/[\p{L}\p{N}]+/gu)?.length ?? 0) >= 3 &&
        containsAction(shot, c.evidence),
    );
    if (!supported) missing.set(i + 1, beats[i].action);
  }
  return missing;
}

// H3 repeats the subject and sometimes the action in non-playback sections.
function visiblePrompt(shot: Shot) {
  if (shot.profile !== h3Profile.id) return shot.prompt;
  return (
    shot.prompt.match(
      /detailed_description:[\s\S]*?\[Shot 1\]\s*([\s\S]*?)\n\noverall_soundscape:/,
    )?.[1] ?? shot.prompt
  );
}

// The generated conditions can name the action even if the planner actually
// describes the opposite movement. Check the staged action independently.
export function stagedAction(shot: Shot) {
  const visible = visiblePrompt(shot);
  const applied = shot.state?.applied;
  return applied && visible.endsWith(applied)
    ? visible.slice(0, -applied.length).trimEnd()
    : visible;
}

function containsAction(shot: Shot, action: string) {
  const words = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  return ` ${words(stagedAction(shot))} `.includes(` ${words(action)} `);
}
