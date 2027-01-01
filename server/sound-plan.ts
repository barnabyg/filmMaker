import { cue, findCue, scenarioLines } from "../shared/dialogue.ts";
import { castNameKey } from "../shared/cast.ts";
import { checkMotion } from "./staging.ts";
import type {
  Performance,
  Storyboard,
  UntimedPerformance,
} from "../shared/storyboard.ts";
import { h3Profile } from "../shared/h3.ts";
import { cutTimeline, defaultExport, type Cut } from "../shared/film.ts";
import { effectiveInputs } from "../shared/production.ts";
import { StoryboardError } from "./storyboard.ts";
import type { Beat } from "./timed-plan.ts";

export type Speech = Omit<Performance, "shotId">;

export const deliveryGuide = `For each numbered line assign one delivery, in order, e.g. "deliveries":[{"line":1,"shot":2,"speaker":"Courier","language":"English","offScreen":false}]. Use stable speaker names from the scenario, including off-screen voices. Preserve supplied language and speaker. Only H3 can speak.`;
export const soundGuide = `${deliveryGuide} Allow 150 words/min plus a quarter second per line within the visible cut. Never put speech in the action phrase. Use [] if no lines. Each beat also needs "ambience" (background and level at a scene change, empty string to continue the previous scene) and "silence" (true only for deliberate silence). No dialogue or music in ambience. `;
export const audioSchema = {
  deliveries: {
    type: "array",
    items: {
      type: "object",
      properties: {
        memberId: { type: ["string", "null"] },
        line: { type: "integer" },
        shot: { type: "integer" },
        speaker: { type: "string" },
        language: { type: "string" },
        offScreen: { type: "boolean" },
      },
      required: [
        "memberId",
        "line",
        "shot",
        "speaker",
        "language",
        "offScreen",
      ],
      additionalProperties: false,
    },
  },
};

function readDeliveries(
  lines: ReturnType<typeof scenarioLines>,
  outline: unknown,
  count: number,
) {
  if (
    !outline ||
    typeof outline !== "object" ||
    !("deliveries" in outline) ||
    !Array.isArray(outline.deliveries) ||
    outline.deliveries.length !== lines.length
  )
    throw new StoryboardError(
      `Return a deliveries array. Assign all ${lines.length} lines to audible H3 shots, including “${lines[0].text}”.`,
    );
  const { deliveries } = outline;
  return lines.map((line) => {
    const delivery = deliveries[line.line - 1];
    if (
      delivery?.line !== line.line ||
      !Number.isInteger(delivery.shot) ||
      delivery.shot < 0 ||
      delivery.shot > count ||
      typeof delivery.speaker !== "string" ||
      !delivery.speaker.trim() ||
      typeof delivery.language !== "string" ||
      !delivery.language.trim() ||
      typeof delivery.offScreen !== "boolean"
    )
      throw new StoryboardError(
        `Assign shot, speaker and language for line ${line.line} “${line.text}”.`,
      );
    return { line, delivery };
  });
}

function recordedSpeaker(board: Storyboard, speaker: string) {
  const key = castNameKey(speaker);
  const matches = board.cast?.filter((m) => castNameKey(m.name) === key);
  if (matches?.length === 1 && matches[0].voiceReference) return matches[0].id;
}

function voiceAssignments(board: Storyboard) {
  const voices = new Map<string, number>();
  const reserved = new Set(board.cast?.map((m) => m.voice));
  for (const line of board.brief.performances ?? []) {
    voices.set(
      line.memberId ?? `name:${line.speaker.toLowerCase()}`,
      line.voice,
    );
    reserved.add(line.voice);
  }
  return (memberId: string | undefined, speaker: string) => {
    const member = board.cast?.find((m) => m.id === memberId);
    if (memberId !== undefined && !member)
      throw new StoryboardError("Unknown cast member ID for speaker.");
    const key = memberId ?? `name:${speaker.toLowerCase()}`;
    let voice = member?.voice ?? voices.get(key);
    if (!voice) {
      voice = 1;
      while (reserved.has(voice)) voice++;
    }
    voices.set(key, voice);
    reserved.add(voice);
    return voice;
  };
}

function placeSpeech(description: string, cues: string[]) {
  const parts = description.split(/\[speech\]/i);
  // Older planners supply only visuals. Keep the opening speech ahead
  // of the closing action even when there are no placement markers.
  if (parts.length === 1) return [...cues, description].join(" ");
  if (parts.length !== cues.length + 1)
    throw new StoryboardError(
      `Use exactly ${cues.length} [Speech] markers in this H3 description, one per assigned line.`,
    );
  return parts.map((part, i) => part + (cues[i] ?? "")).join("");
}

// Plan shots has no timed beats. Bind each delivery to the selected shot
// and use the original quote for both the editable dialogue and H3 prompt.
export function assignShotSpeech(
  lines: ReturnType<typeof scenarioLines>,
  reply: unknown,
  shots: { profile: string; prompt: unknown; dialogue: string; id?: string }[],
  board: Storyboard,
) {
  const assignVoice = voiceAssignments(board);
  const assigned = shots.map(() => [] as Omit<UntimedPerformance, "shotId">[]);
  let last = 1;
  for (const { line, delivery } of readDeliveries(lines, reply, shots.length)) {
    const index = delivery.shot - 1;
    if (delivery.shot < last || shots[index]?.profile !== h3Profile.id)
      throw new StoryboardError(
        "Assign each line in order to a speaking H3 shot.",
      );
    last = delivery.shot;
    const speaker: string = line.speaker ?? delivery.speaker.trim();
    const language: string = line.language ?? delivery.language.trim();
    if (/[<>\r\n]/.test(speaker) || /[[\]<>\r\n]/.test(language))
      throw new StoryboardError("Use plain speaker and language names.");
    const memberId = delivery.memberId ?? recordedSpeaker(board, speaker);
    assigned[index].push({
      memberId,
      speaker,
      language,
      text: line.text,
      offScreen: delivery.offScreen,
      voice: assignVoice(memberId, speaker),
      untimed: true,
    });
  }
  const proposed = shots.map((shot, i) => {
    const dialogue = assigned[i].map((p) => p.text).join("\n");
    const locked = board.shots.find((s) => s.locked && s.id === shot.id);
    if (locked) {
      if (locked.dialogue !== dialogue)
        throw new StoryboardError(
          "Keep the original dialogue on locked shots.",
        );
      return shot;
    }
    if (shot.profile !== h3Profile.id) return { ...shot, dialogue: "" };
    const prompt = shot.prompt;
    if (
      !prompt ||
      typeof prompt !== "object" ||
      !("description" in prompt) ||
      typeof prompt.description !== "string"
    )
      throw new StoryboardError(
        "Supply a detailed H3 prompt with description.",
      );
    if (/<\/?d>/i.test(JSON.stringify(prompt)))
      throw new StoryboardError(
        "Omit dialogue tags from H3 prompts. Supply deliveries separately.",
      );
    return {
      ...shot,
      dialogue,
      prompt: {
        ...prompt,
        description: placeSpeech(prompt.description, assigned[i].map(cue)),
      },
    };
  });
  return { proposed, assigned };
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
  const lines = scenarioLines(board.brief);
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
  const assignVoice = voiceAssignments(board);
  let cursor = 0;
  for (const { line, delivery } of readDeliveries(
    lines,
    outline,
    beats.length,
  )) {
    const old = previous[line.line - 1];
    const retained = old?.text === line.text ? old : undefined;
    const speaker =
      line.speaker ?? retained?.speaker ?? delivery.speaker.trim();
    const language =
      line.language ?? retained?.language ?? delivery.language.trim();
    const offScreen = retained?.offScreen ?? delivery.offScreen;
    const memberId =
      retained && retained.speaker === speaker
        ? retained.memberId
        : (delivery.memberId ?? undefined);
    const voice = assignVoice(memberId, speaker);
    const prior = board.shots.findIndex((s) => s.id === old?.shotId);
    if (board.shots[prior]?.locked) {
      if (
        "untimed" in old ||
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
        memberId,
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

export function checkTiming(board: Storyboard, fps: number, cut?: Cut) {
  const timeline = cutTimeline({
    board,
    settings: { ...defaultExport, fps },
    takeIds: cut?.takeIds,
    h3Durations: cut?.h3Durations,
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
  if (!plan || (plan.length && plan.every((line) => "untimed" in line))) return;
  const lines = scenarioLines(board.brief);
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
    const inputs = assigned.length ? effectiveInputs(board, shot) : undefined;
    if (inputs && inputs.profile !== h3Profile.id)
      fail(`Wan is silent. “${assigned[0].text}” needs H3.`);
    const prompt = shot.manualPrompt?.text ?? shot.prompt;
    const [picture, sound = ""] = prompt.split("\n\noverall_soundscape:");
    const playback = picture.split("\n[Shot 1] ")[1] ?? "";
    let start = 0;
    for (const line of assigned) {
      if (
        "start" in line &&
        (line.start * fps < timeline[i].sourceStart ||
          line.end * fps > timeline[i].sourceEnd)
      )
        fail(
          `“${line.text}” needs ${line.start}–${line.end} s inside the selected interval.`,
        );
      const hit = findCue(
        playback,
        line,
        start,
        shot.manualPrompt ? inputs?.cast : undefined,
      );
      // A short reply like “No” can be part of a word like “None”.
      const quoted = line.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (
        !hit ||
        new RegExp(`(?<![\\p{L}\\p{N}])${quoted}(?![\\p{L}\\p{N}])`, "u").test(
          sound,
        )
      )
        fail(
          `The render prompt must keep “${line.text}” with ${line.speaker} in the timed description, separate from effects and music.`,
        );
      if (hit) start = hit.index + hit.text.length;
    }
    if (
      (prompt.match(/<d>/gi)?.length ?? 0) !== assigned.length ||
      shot.dialogue !== assigned.map((line) => line.text).join("\n")
    )
      fail("The dialogue and render prompt must match the plan exactly.");
  }
}

function mergeSounds(ambience = "", effects = "") {
  const base = ambience.trim();
  if (!base) return effects.trim();
  // Remove echoes of the outline, preserving deliberate repeated effects.
  const sentences = (s: string) => s.trim().split(/(?<=[.!?])\s+/);
  const key = (s: string) =>
    s
      .toLowerCase()
      .replace(/\s+/g, " ")
      .replace(/[.!?]+$/, "")
      .trim();
  const background = new Set(sentences(base).map(key));
  const extra = sentences(effects)
    .filter((s) => !background.has(key(s)))
    .join(" ");
  return extra ? `${base}${/[.!?]$/.test(base) ? "" : "."} ${extra}` : base;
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
    !draft.description.trim()
  )
    throw new StoryboardError(
      `Shot ${beat.shot}: the planner omitted the H3 visual description. Return a prompt object with references, summary, style, description, soundscape and music.`,
    );
  // Effects are optional when the outline already supplies the scene sound.
  const effects =
    "soundscape" in draft && typeof draft.soundscape === "string"
      ? draft.soundscape.trim()
      : "";
  const soundscape = beat.silence
    ? "Complete silence."
    : mergeSounds(beat.ambience, effects);
  if (!soundscape)
    throw new StoryboardError(
      `Shot ${beat.shot}: the planner omitted the H3 soundscape. Include physical sounds in prompt.soundscape, separate from dialogue and music.`,
    );
  return {
    ...shot,
    dialogue: lines.map((line) => line.text).join("\n"),
    sound: soundscape,
    prompt: {
      ...draft,
      description: placeSpeech(draft.description, lines.map(cue)),
      soundscape,
      ...(beat.silence && { music: "None." }),
    },
  };
}
