import { checkMotion } from "./staging.ts";
import type { Brief, Performance, Storyboard } from "../shared/storyboard.ts";
import { h3Profile } from "../shared/h3.ts";
import { cutTimeline, defaultExport, type Cut } from "../shared/film.ts";
import { effectiveInputs } from "../shared/production.ts";
import { StoryboardError } from "./storyboard.ts";
import type { Beat } from "./timed-plan.ts";

export type Speech = Omit<Performance, "shotId">;

export const soundGuide = `For each numbered line assign one delivery, in order, e.g. "deliveries":[{"line":1,"shot":2,"speaker":"Courier","language":"English","offScreen":false}]. Use stable speaker names from the scenario, including off-screen voices. Preserve supplied language and speaker. Only H3 can speak. Allow 150 words/min plus a quarter second per line within the visible cut. Never put speech in the action phrase. Use [] if no lines. Each beat also needs "ambience" (background and level at a scene change, empty string to continue the previous scene) and "silence" (true only for deliberate silence). No dialogue or music in ambience. `;
export const audioSchema = {
  deliveries: {
    type: "array",
    items: {
      type: "object",
      properties: {
        line: { type: "integer" },
        shot: { type: "integer" },
        speaker: { type: "string" },
        language: { type: "string" },
        offScreen: { type: "boolean" },
      },
      required: ["line", "shot", "speaker", "language", "offScreen"],
      additionalProperties: false,
    },
  },
};

export function suppliedLines(brief: Brief) {
  const quotes = Array.from(
    brief.scenario.matchAll(
      /“([^”]+)”|"([^"]+)"|‘(.+?)’(?!\p{L})|(?<!\p{L})'(.+?)'(?!\p{L})/gu,
    ),
    (match) => (match[1] ?? match[2] ?? match[3] ?? match[4]).trim(),
  );
  return [
    ...quotes,
    ...brief.dialogue.split(/\r?\n/).map((line) => line.trim()),
  ]
    .filter(Boolean)
    .map((raw, i) => {
      const label =
        (i >= quotes.length &&
          raw.match(/^([^:[\]]+?)(?:\s+\[([^\]]+)\])?:\s+(.+)$/)) ||
        undefined;
      return {
        line: i + 1,
        text: label?.[3] ?? raw,
        speaker: label?.[1],
        language: label?.[2],
      };
    });
}

export function planSound(
  board: Storyboard,
  beats: Beat[],
  fps: number,
  outline: unknown,
) {
  let ambience = "";
  for (const beat of beats) {
    ambience = beat.ambience || ambience;
    beat.ambience = ambience;
  }
  const lines = suppliedLines(board.brief);
  const previous = board.brief.performances ?? [];
  for (const [i, old] of previous.entries()) {
    const shot = board.shots.findIndex((s) => s.id === old.shotId && s.locked);
    const line = lines[i];
    if (
      shot >= 0 &&
      (line?.text !== old.text ||
        (line.speaker && line.speaker !== old.speaker) ||
        (line.language && line.language !== old.language))
    )
      throw new StoryboardError(
        `Shot ${shot + 1} is locked with “${old.text}”. Unlock it to change the dialogue.`,
      );
  }
  if (!lines.length) return;
  if (
    !outline ||
    typeof outline !== "object" ||
    !("deliveries" in outline) ||
    !Array.isArray(outline.deliveries) ||
    outline.deliveries.length !== lines.length
  )
    throw new StoryboardError(
      `Assign all ${lines.length} lines to audible H3 shots, including “${lines[0].text}”.`,
    );
  const voices = new Map<string, number>();
  let cursor = 0;
  for (const line of lines) {
    const delivery = outline.deliveries[line.line - 1];
    if (
      delivery?.line !== line.line ||
      !Number.isInteger(delivery.shot) ||
      (delivery.shot !== 0 && !beats[delivery.shot - 1]) ||
      typeof delivery.speaker !== "string" ||
      !delivery.speaker.trim() ||
      typeof delivery.language !== "string" ||
      !delivery.language.trim() ||
      typeof delivery.offScreen !== "boolean"
    )
      throw new StoryboardError(
        `Assign shot, speaker and language for line ${line.line} “${line.text}”.`,
      );
    const old = previous[line.line - 1];
    const retained = old?.text === line.text ? old : undefined;
    const speaker =
      line.speaker ?? retained?.speaker ?? delivery.speaker.trim();
    const language =
      line.language ?? retained?.language ?? delivery.language.trim();
    const offScreen = retained?.offScreen ?? delivery.offScreen;
    const name = speaker.toLowerCase();
    const voice = voices.get(name) ?? voices.size + 1;
    voices.set(name, voice);
    const prior = board.shots.findIndex((s) => s.id === old?.shotId);
    if (board.shots[prior]?.locked) {
      if (
        cursor > prior ||
        speaker !== old.speaker ||
        old.offScreen !== offScreen ||
        old.language !== language ||
        voice !== old.voice ||
        beats[prior].silence
      )
        throw new StoryboardError(
          `Shot ${prior + 1} has a locked performance of “${old.text}”. Unlock it or keep its original speaker, language, sound and order.`,
        );
      const beat = beats[prior];
      beat.speech ??= [];
      beat.speech.push(old);
      cursor = prior;
      continue;
    }
    const preferred = retained && prior >= 0 ? prior + 1 : delivery.shot;
    const length =
      line.text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word))
        .length / 2.5 || 0.4;
    const candidates = beats
      .filter(
        (b, i) =>
          i >= cursor &&
          b.profile === h3Profile.id &&
          !b.silence &&
          !board.shots[i]?.locked,
      )
      .sort(
        (a, b) => Math.abs(a.shot - preferred) - Math.abs(b.shot - preferred),
      );
    let assigned = false;
    for (const beat of candidates) {
      const start = Number(((beat.speech?.at(-1)?.end ?? 0) + 0.25).toFixed(2));
      const end = Number((start + length).toFixed(2));
      if (end * fps > beat.endFrame - beat.startFrame) continue;
      beat.speech ??= [];
      beat.speech.push({
        text: line.text,
        speaker,
        language,
        offScreen,
        voice,
        start,
        end,
      });
      cursor = beat.shot - 1;
      assigned = true;
      break;
    }
    if (!assigned) {
      const available = Math.max(
        0,
        ...candidates.map(
          (b) =>
            (b.endFrame - b.startFrame) / fps - (b.speech?.at(-1)?.end ?? 0),
        ),
      );
      throw new StoryboardError(
        `Line ${line.line} “${line.text}” needs ${length + 0.25} s. Only ${Number(available.toFixed(3))} s remain in the longest visible H3 interval. Lengthen or unlock a speaking shot. Wan is silent.`,
      );
    }
  }
}

function cue(line: Speech) {
  return `${line.speaker} (S${line.voice})${line.offScreen ? " off-screen" : ""} speaks from ${line.start} to ${line.end} seconds: <d>[${line.language}] ${line.text}</d>`;
}

export function checkTiming(board: Storyboard, fps: number, cut?: Cut) {
  const timeline = cutTimeline({
    board,
    settings: { ...defaultExport, fps },
    trims: cut?.trims,
    sourceOffsets: cut?.sourceOffsets,
  });
  // Timing evidence belongs to one source, never to a new seed or resolution.
  // Keep the storyboard intact and re-run the same guard on the measured window.
  const shots = board.shots.map((shot, i) => {
    const revision = cut?.observedMotion?.[shot.id];
    const plan = shot.staging?.window;
    if (
      !cut ||
      !revision ||
      !shot.staging ||
      !plan ||
      revision.fps !== fps ||
      revision.takeId !== cut.takeIds[i] ||
      revision.action !== shot.action ||
      revision.planned.start !== plan.start ||
      revision.planned.end !== plan.end
    )
      return shot;
    const { events } = revision;
    if (
      !events.length ||
      events.some(
        ({ start, end }, j) =>
          !Number.isSafeInteger(start) ||
          !Number.isSafeInteger(end) ||
          start < 0 ||
          end <= start + 2 ||
          (j > 0 && start < events[j - 1].end - 1),
      )
    )
      throw new StoryboardError("Invalid observed action interval.");
    return {
      ...shot,
      staging: {
        ...shot.staging,
        window: {
          start: events[0].start / fps,
          end: events[events.length - 1].end / fps,
        },
      },
    };
  });
  checkMotion({ ...board, shots }, fps, timeline);
  const plan = board.brief.performances;
  if (!plan) return;
  const lines = suppliedLines(board.brief);
  const ordered = board.shots.flatMap((shot) =>
    plan.filter((p) => p.shotId === shot.id),
  );
  if (
    ordered.length !== plan.length ||
    lines.length !== plan.length ||
    lines.some(
      ({ text, speaker, language }, i) =>
        text !== ordered[i].text ||
        plan[i] !== ordered[i] ||
        (speaker && speaker !== ordered[i].speaker) ||
        (language && language !== ordered[i].language),
    )
  )
    throw new StoryboardError(
      "The dialogue or shot order changed. Plan timed beats again to assign every line.",
    );

  for (const [i, shot] of board.shots.entries()) {
    const assigned = plan.filter((line) => line.shotId === shot.id);
    const fail = (problem: string) => {
      throw new StoryboardError(
        `Shot ${i + 1}: ${problem} ${shot.locked ? "Unlock this shot and " : ""}Plan timed beats again.`,
        { shotId: shot.id, field: "prompt" },
      );
    };
    if (
      assigned.length &&
      effectiveInputs(board, shot).profile !== h3Profile.id
    )
      fail(`Wan is silent. “${assigned[0].text}” needs H3.`);
    const [picture, sound = ""] = shot.prompt.split("\n\noverall_soundscape:");
    const playback = picture.split("\n[Shot 1] ")[1] ?? "";
    let start = 0;
    for (const line of assigned) {
      if (
        line.start * fps < timeline[i].sourceStart ||
        line.end * fps > timeline[i].sourceEnd
      )
        fail(
          `“${line.text}” needs ${line.start}–${line.end} s inside the selected interval.`,
        );
      const expected = cue(line);
      const index = playback.indexOf(expected, start);
      // A short reply like “No” can be part of a word like “None”.
      const quoted = line.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (
        index === -1 ||
        new RegExp(`(?<![\\p{L}\\p{N}])${quoted}(?![\\p{L}\\p{N}])`, "u").test(
          sound,
        )
      )
        fail(
          `The render prompt must keep “${line.text}” with ${line.speaker} in the timed description, separate from effects and music.`,
        );
      start = index + expected.length;
    }
    if (
      (shot.prompt.match(/<d>/gi)?.length ?? 0) !== assigned.length ||
      shot.dialogue !== assigned.map((line) => line.text).join("\n")
    )
      fail("The dialogue and render prompt must match the plan exactly.");
  }
}

export function withSpeech(shot: { prompt: unknown }, beat: Beat) {
  const lines = beat.speech ?? [];
  if (/<\/?d>/i.test(JSON.stringify(shot.prompt)))
    throw new StoryboardError(
      `Shot ${beat.shot}: remove all dialogue tags. The timed lines will be added separately.`,
    );
  if (beat.profile !== h3Profile.id)
    return {
      ...shot,
      dialogue: "",
      sound: beat.silence ? "Intentional silence" : "Silent Wan",
    };
  const draft = shot.prompt;
  if (
    !draft ||
    typeof draft !== "object" ||
    !("description" in draft) ||
    typeof draft.description !== "string" ||
    !("soundscape" in draft) ||
    typeof draft.soundscape !== "string"
  )
    throw new StoryboardError("Supply a detailed H3 prompt with soundscape.");
  const soundscape = beat.silence
    ? "Complete silence."
    : [beat.ambience, draft.soundscape].filter(Boolean).join(". ");
  return {
    ...shot,
    dialogue: lines.map((line) => line.text).join("\n"),
    sound: soundscape,
    prompt: {
      ...draft,
      description: [draft.description, ...lines.map(cue)].join(" "),
      soundscape,
      ...(beat.silence && { music: "None." }),
    },
  };
}
