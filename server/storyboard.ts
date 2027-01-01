import { blockingConflict } from "../shared/blocking.ts";
import { characterPin } from "./character-pin.ts";
import { parseFilmSettings } from "./film-settings.ts";
import { voiceInputs } from "../shared/voice-reference.ts";
import { projectVoice } from "./voices.ts";
import { existsSync } from "node:fs";
import {
  freezeCast,
  shotMembers,
  castIssue,
  castIdentityIssue,
  castDetails,
} from "../shared/cast.ts";
import { imagePath, projectImages } from "./assets.ts";
import { migrateBrief, scenarioLimit } from "../shared/dialogue.ts";
import {
  h3Size,
  h3SizeMessage,
  h3SizeTarget,
  nativePresets,
  type H3Resolution,
} from "../shared/native.ts";
import { InputError } from "./http.ts";
import { checkContinuity } from "../shared/continuity.ts";
import { parseSettings, dictionary, parseCard } from "./production.ts";
import {
  effectiveInputs,
  staleScreenGuidance,
  imageAssignments,
  withWanDurations,
} from "../shared/production.ts";
import { db } from "./store.ts";
import {
  views,
  type Staging,
  blankStoryboard,
  shotFields,
  shotIssue,
  type Brief,
  type Performance,
  type UntimedPerformance,
  type Shot,
  type ShotCastMember,
  type CastMember,
  type Storyboard,
} from "../shared/storyboard.ts";
export class StoryboardError extends InputError {}
export class StoryboardConflict extends StoryboardError {}
export function requireContinuity(
  board: Storyboard,
  required?: ReadonlySet<string>,
) {
  const { shots } = board;
  for (const [i, check] of checkContinuity(shots).entries()) {
    const shot = shots[i];
    const message =
      blockingConflict(shots, i, board.cast ?? []) ||
      (shot.blocking &&
        shot.manualPrompt &&
        staleScreenGuidance(shot, effectiveInputs(board, shot)) &&
        "Screen directions in the manual prompt are stale. Update the Cast guidance.") ||
      ((!required || required.has(shot.id)) && check.message);
    if (message)
      throw new StoryboardError(`Shot ${i + 1}: ${message}`, {
        field: "continuity",
        shotId: shot.id,
      });
  }
}
export function parseFacts(raw: unknown) {
  if (!Array.isArray(raw) || raw.length > 64)
    throw new StoryboardError("List up to 64 continuity facts per shot.");
  return raw.map((value) => {
    const fact = record(value);
    function field(name: string, optional = false) {
      // An omitted blank in a planner reply supplies no change or exemption.
      // Continuity still checks first appearances and every state transition.
      if (optional && fact[name] == null) return "";
      const value = textField(fact[name], name).trim();
      if (value.length > 240 || /[<>\r\n]|\[shot\s+\d+\]/i.test(value))
        throw new StoryboardError(
          "Use short continuity phrases without prompt tags.",
        );
      return value;
    }
    const subject = field("subject"),
      attribute = field("attribute");
    if (!subject || !attribute)
      throw new StoryboardError(
        "Name the subject and attribute for each continuity fact.",
      );
    return {
      subject,
      attribute,
      ...(fact.identity === true && { identity: true }),
      start: field("start", true),
      change: field("change", true),
      end: field("end", true),
      reason: field("reason", true),
    };
  });
}
export function readStoryboard(projectId: string): Storyboard {
  const row = db
    .prepare("SELECT content FROM storyboards WHERE project_id=?")
    .get(projectId);
  if (!row) return blankStoryboard();
  const board: Storyboard = JSON.parse(String(row.content));
  board.brief = migrateBrief(board.brief);
  return board;
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new StoryboardError("Expected a storyboard object");
  return value as Record<string, unknown>;
}
function textField(value: unknown, name: string, limit = 12000) {
  if (typeof value !== "string" || value.length > limit)
    throw new StoryboardError(
      `Invalid ${name} text (maximum ${limit} characters)`,
    );
  return value;
}
function parsePerformance(value: unknown): Performance | UntimedPerformance {
  const p = record(value);
  if (
    typeof p.offScreen !== "boolean" ||
    typeof p.voice !== "number" ||
    !Number.isSafeInteger(p.voice) ||
    p.voice < 1
  )
    throw new StoryboardError("Invalid dialogue timing or voice.");
  const line = {
    memberId:
      p.memberId === undefined
        ? undefined
        : textField(p.memberId, "speaker ID", 64),
    text: textField(p.text, "line"),
    speaker: textField(p.speaker, "speaker"),
    language: textField(p.language, "language"),
    shotId: textField(p.shotId, "shot"),
    voice: p.voice,
    offScreen: p.offScreen,
  };
  if (p.untimed === true && p.start === undefined && p.end === undefined)
    return { ...line, untimed: true };
  if (
    typeof p.start !== "number" ||
    typeof p.end !== "number" ||
    !(p.start >= 0 && p.end > p.start && p.end <= 15)
  )
    throw new StoryboardError("Invalid dialogue timing or voice.");
  return { ...line, start: p.start, end: p.end };
}
export function parseBrief(value: unknown): Brief {
  const b = record(value);
  if (
    typeof b.runtime !== "number" ||
    !Number.isFinite(b.runtime) ||
    b.runtime <= 0 ||
    b.runtime > 3600
  )
    throw new StoryboardError(
      "Target runtime must be greater than zero and at most 3600 seconds",
      { field: "runtime" },
    );
  if (b.performances !== undefined && !Array.isArray(b.performances))
    throw new StoryboardError("Invalid dialogue plan.");
  return {
    ...(b.performances && {
      performances: b.performances.map(parsePerformance),
    }),
    ...migrateBrief({
      scenario: textField(
        b.scenario,
        "scenario",
        b.dialogue ? 12000 : scenarioLimit,
      ),
      dialogue:
        b.dialogue === undefined ? "" : textField(b.dialogue, "dialogue"),
    }),
    runtime: b.runtime,
    ...(typeof b.runtimeEdited === "boolean" && {
      runtimeEdited: b.runtimeEdited,
    }),
    style: textField(b.style, "style"),
  };
}
export function parseShot(value: unknown): Shot {
  const s = record(value);
  if (
    typeof s.id !== "string" ||
    !/^[a-zA-Z0-9_-]{1,80}$/.test(s.id) ||
    typeof s.profile !== "string" ||
    s.profile.length > 80 ||
    typeof s.duration !== "number" ||
    !Number.isFinite(s.duration) ||
    typeof s.locked !== "boolean"
  )
    throw new StoryboardError(
      "Invalid shot identity, workflow, duration or lock",
    );
  const fields = Object.fromEntries(
    Object.keys(shotFields).map((key) => [key, textField(s[key], key)]),
  ) as Pick<Shot, keyof typeof shotFields>;
  const manual =
    s.manualPrompt === undefined ? undefined : record(s.manualPrompt);
  let staging: Staging | undefined;
  if (s.staging !== undefined) {
    const data = record(s.staging);
    const view = views.find((v) => v === data.view);
    if (!view) throw new StoryboardError("Choose a valid shot view.");
    staging = { view };
    if (data.window !== undefined) {
      const { start, end } = record(data.window);
      if (
        typeof start !== "number" ||
        typeof end !== "number" ||
        !Number.isFinite(end) ||
        !(start >= 0 && end > start)
      )
        throw new StoryboardError("Invalid action interval.");
      staging.window = { start, end };
    }
  }
  const state = s.state === undefined ? undefined : record(s.state);
  const input: Pick<Shot, "openingImageId" | "loraStrength" | "continuation"> =
    {};
  const isId = (id: unknown): id is string =>
    typeof id === "string" && /^[a-zA-Z0-9_-]{1,80}$/.test(id);
  if (s.openingImageId !== undefined) {
    if (!isId(s.openingImageId))
      throw new StoryboardError("Invalid opening image");
    input.openingImageId = s.openingImageId;
  }
  if (s.loraStrength !== undefined) {
    const strength = s.loraStrength;
    if (
      strength !== null &&
      (typeof strength !== "number" ||
        !Number.isFinite(strength) ||
        strength < 0 ||
        strength > 2)
    )
      throw new StoryboardError("Choose a LoRA strength between 0 and 2");
    input.loraStrength = strength;
  }
  if (s.continuation !== undefined) {
    const { shotId, takeId, frame } = record(s.continuation);
    if (
      !isId(shotId) ||
      (takeId !== undefined && !isId(takeId)) ||
      (frame !== "cut-end" &&
        (typeof frame !== "number" ||
          !Number.isSafeInteger(frame) ||
          frame < 0))
    )
      throw new StoryboardError(
        "Choose a source shot and a non-negative frame number",
        { field: "source-frame-number", shotId: s.id },
      );
    input.continuation = { shotId, frame };
    if (takeId !== undefined) input.continuation.takeId = takeId;
  }
  return {
    ...input,
    ...fields,
    ...(manual && {
      manualPrompt: {
        ...(manual.managedCast !== undefined && {
          managedCast: textField(manual.managedCast, "Cast directions"),
        }),
        text: textField(manual.text, "manual H3 prompt"),
        source: textField(manual.source, "prompt inputs", 128 * 1024),
      },
    }),
    ...(s.blockingIssue !== undefined && {
      blockingIssue: textField(s.blockingIssue, "screen order", 240),
    }),
    ...(s.newScene === true && { newScene: true }),
    ...(typeof s.faceToFace === "boolean" && { faceToFace: s.faceToFace }),
    ...(s.blocking !== undefined && { blocking: parseBlocking(s.blocking) }),
    cast: parseCastLinks(s.cast, s.locked),
    viewId: s.viewId == null ? s.viewId : textField(s.viewId, "View ID", 80),
    settingId:
      s.settingId === undefined
        ? undefined
        : textField(s.settingId, "Setting ID", 80),
    settingIndex:
      s.settingIndex === 0 || s.settingIndex === 1 || s.settingIndex === 2
        ? s.settingIndex
        : undefined,
    portraitFirst: s.portraitFirst === true || undefined,
    ...(staging && { staging }),
    ...(state && {
      state: {
        facts: parseFacts(state.facts),
        ...(state.conceal !== undefined && {
          conceal: textField(state.conceal, "protected discovery"),
        }),
        applied: textField(state.applied, "continuity"),
        ...(state.preserve === true && { preserve: true }),
      },
    }),
    ...(s.scene !== undefined ? { scene: textField(s.scene, "scene") } : {}),
    ...(s.inputs !== undefined
      ? { inputs: parseSettings(s.inputs, { scope: "shot", shotId: s.id }) }
      : {}),
    id: s.id,
    profile: s.profile,
    duration: s.duration,
    locked: s.locked,
  };
}
export function parseImageIds(value: unknown) {
  if (value === undefined) return;
  if (
    !Array.isArray(value) ||
    !value.every((id) => typeof id === "string" && /^[\w-]+$/.test(id))
  )
    throw new StoryboardError(
      "Choose planning images from the project library.",
    );
  return [...new Set<string>(value)];
}

function parseBlocking(raw: unknown): Shot["blocking"] {
  const { start, end, inherited, reverse } = record(raw);
  if (
    !Array.isArray(start) ||
    start.length !== 2 ||
    start[0] === start[1] ||
    !start.every((id) => typeof id === "string" && /^[\w-]{1,64}$/.test(id)) ||
    typeof inherited !== "boolean"
  )
    throw new StoryboardError(
      "Choose two distinct Cast members for screen order.",
    );
  if (
    end !== undefined &&
    (!Array.isArray(end) ||
      end.length !== 2 ||
      end[0] !== start[1] ||
      end[1] !== start[0])
  )
    throw new StoryboardError(
      "An exchange must end with the same two Cast members in reverse order.",
    );
  const blocking: NonNullable<Shot["blocking"]> = {
    start: [start[0], start[1]],
    inherited,
  };
  if (end) blocking.end = [end[0], end[1]];
  if (reverse !== undefined) {
    const { scope, reason } = record(reverse);
    if (
      end ||
      (scope !== "scene" && scope !== "shot") ||
      typeof reason !== "string" ||
      !reason.trim() ||
      reason.length > 240
    )
      throw new StoryboardError(
        "Explain the camera reversal in up to 240 characters and choose its scope.",
      );
    blocking.reverse = { scope, reason: reason.trim() };
  }
  return blocking;
}
function parseCastLinks(raw: unknown, locked: boolean) {
  if (raw === undefined) return;
  if (!Array.isArray(raw))
    throw new StoryboardError("Expected a list of cast assignments.");
  let hasPrincipal = false;
  return raw.map((value) => {
    const link = record(value);
    if (link.textOnly !== undefined && typeof link.textOnly !== "boolean")
      throw new StoryboardError("Invalid text-only guidance.");
    if (link.principal !== undefined && typeof link.principal !== "boolean")
      throw new StoryboardError("Invalid principal person.");
    if (link.principal) {
      if (hasPrincipal)
        throw new StoryboardError("Choose only one principal person per shot.");
      hasPrincipal = true;
    }
    const optional = (name: string, limit = 12000) =>
      link[name] === undefined ? undefined : textField(link[name], name, limit);
    return {
      memberId: textField(link.memberId, "cast ID", 64),
      portraitId: optional("portraitId", 64),
      lockedName: locked ? optional("lockedName", 255) : undefined,
      principal: link.principal,
      textOnly: link.textOnly,
      position: optional("position"),
      action: optional("action"),
      costume: optional("costume"),
    };
  });
}
export function parseCast(raw: unknown, projectId?: string) {
  if (raw === undefined) return;
  if (!Array.isArray(raw))
    throw new StoryboardError("Expected a list of cast members.");
  const cast = raw.map((value) => {
    const m = record(value);
    if (m.voice !== undefined && typeof m.voice !== "number")
      throw new StoryboardError("Invalid voice number.");
    let voiceReference: CastMember["voiceReference"];
    if (m.voiceReference !== undefined) {
      const id = textField(record(m.voiceReference).id, "voice reference", 64);
      voiceReference = projectId ? projectVoice(projectId, id) : undefined;
      if (!voiceReference)
        throw new StoryboardError(
          "Choose a voice reference from this project.",
        );
    }
    if (!Array.isArray(m.portraitIds))
      throw new StoryboardError("Choose portraits from the library.");
    return {
      portraitOverride: m.portraitOverride === true || undefined,
      voiceOverride: m.voiceOverride === true || undefined,
      character:
        m.character === undefined
          ? undefined
          : characterPin(projectId, record(m.character).pinId),
      id: textField(m.id, "cast ID", 64),
      name: textField(m.name, "cast name", 255).trim(),
      appearance: textField(m.appearance, "fixed appearance"),
      costume: textField(m.costume, "costume"),
      voice: m.voice,
      voiceReference,
      portraitIds: m.portraitIds.map((id) => textField(id, "portrait ID", 64)),
      defaultPortraitId:
        m.defaultPortraitId === undefined
          ? undefined
          : textField(m.defaultPortraitId, "default portrait", 64),
    };
  });
  const problem = castIssue(cast);
  if (problem) throw new StoryboardError(problem);
  return cast;
}
export function validateCastLinks(
  links: ShotCastMember[],
  members: ReadonlyMap<string, CastMember>,
  context = "",
) {
  const used = new Set<string>();
  for (const link of links) {
    const member = members.get(link?.memberId);
    if (!member)
      throw new StoryboardError(
        `${context}Unknown cast member ID. Use an existing ID or propose a new person.`,
      );
    if (used.has(member.id))
      throw new StoryboardError(
        `${context}Choose each visible person once per shot.`,
      );
    used.add(member.id);
    if (
      link.portraitId !== undefined &&
      !member.portraitIds.includes(link.portraitId)
    )
      throw new StoryboardError(
        `${context}Choose a linked portrait of ${member.name}.`,
      );
  }
}
export function parseBoard(
  data: Record<string, unknown>,
  projectId: string,
): Storyboard {
  if (
    !Number.isSafeInteger(data.revision) ||
    !Array.isArray(data.shots) ||
    data.shots.length > 200
  )
    throw new StoryboardError("Expected a revision and up to 200 shots");
  const filmPreset = nativePresets
    .filter((p) => p !== "default")
    .find((p) => p === data.filmPreset);
  if (data.filmPreset !== undefined && !filmPreset)
    throw new StoryboardError("Choose a film format");
  let h3Resolution: H3Resolution | undefined;
  if (data.h3Resolution !== undefined) {
    const r = record(data.h3Resolution);
    if (r.mode === "target" && typeof r.megapixels === "number")
      h3Resolution = { mode: r.mode, megapixels: r.megapixels };
    if (
      r.mode === "custom" &&
      typeof r.width === "number" &&
      typeof r.height === "number"
    )
      h3Resolution = { mode: r.mode, width: r.width, height: r.height };
    if (!filmPreset || !h3Resolution || !h3Size(filmPreset, h3Resolution))
      throw new StoryboardError(h3SizeMessage, h3SizeTarget(h3Resolution));
  }
  if (
    data.allowImageGeneration !== undefined &&
    typeof data.allowImageGeneration !== "boolean"
  )
    throw new StoryboardError(
      "Choose whether to allow automatic image generation.",
    );
  const shots = data.shots.map((raw, index) => {
    try {
      return parseShot(raw);
    } catch (e) {
      if (e instanceof InputError && e.target)
        throw new InputError(`Shot ${index + 1}: ${e.message}`, e.target);
      throw e;
    }
  });
  if (new Set(shots.map((s) => s.id)).size !== shots.length)
    throw new StoryboardError("Shot identities must be unique");
  const cast = parseCast(data.cast, projectId);
  const brief = parseBrief(data.brief);
  const members = new Map(cast?.map((m) => [m.id, m]));
  const previous = readStoryboard(projectId);
  const savedLocks = new Map(
    previous.shots.filter((s) => s.locked).map((s) => [s.id, s]),
  );
  for (const [index, shot] of shots.entries()) {
    if (!shot.locked) continue;
    if (savedLocks.has(shot.id)) {
      shot.frozenCast = freezeCast(previous, shot, cast ?? []);
      continue;
    }
    // A lock may precede adoption in the same draft. Rehydrate its pins from this project.
    const snapshot = parseCast(record(data.shots[index]).frozenCast, projectId);
    for (const old of snapshot ?? []) {
      if (
        !old.character ||
        old.character.id !== members.get(old.id)?.character?.id
      )
        throw new StoryboardError(
          "Choose a locked Character from this film's Cast.",
        );
    }
    shot.frozenCast = snapshot;
  }
  const states = shots.some((s) => s.cast?.length && s.state)
    ? checkContinuity(shots)
    : undefined;
  for (const [index, shot] of shots.entries()) {
    if (states) {
      const conflict = castIdentityIssue(
        shot,
        cast ?? [],
        states[index].conditions,
      );
      if (conflict) throw new StoryboardError(`Shot ${index + 1}: ${conflict}`);
    }
    validateCastLinks(
      shot.cast ?? [],
      shot.frozenCast
        ? new Map(shotMembers(cast ?? [], shot).map((m) => [m.id, m]))
        : members,
      `Shot ${index + 1}: `,
    );
  }
  for (const line of brief.performances ?? [])
    if (line.memberId !== undefined && !members.has(line.memberId))
      throw new StoryboardError("Choose a speaker from this project's Cast.");
  const board: Storyboard = {
    revision: Number(data.revision),
    ...(data.fullTakes === true && { fullTakes: true }),
    filmPreset,
    h3Resolution,
    brief,
    defaults: parseSettings(data.defaults, { scope: "project" }),
    scenes: dictionary(data.scenes, (x, scene) => {
      const shotId = shots.find((s) => s.scene === scene)?.id;
      return (
        parseSettings(x, {
          scope: "scene",
          ...(shotId ? { shotId } : { scene }),
        }) ?? {}
      );
    }),
    filmSettings: parseFilmSettings(projectId, data.filmSettings),
    planningImageIds: parseImageIds(data.planningImageIds),
    removedImageIds: parseImageIds(data.removedImageIds),
    allowImageGeneration: data.allowImageGeneration,
    library: dictionary(data.library, parseCard),
    cast,
    shots,
  };
  for (const inputs of [
    board.defaults,
    ...Object.values(board.scenes ?? {}),
    ...shots.map((s) => s.inputs),
  ]) {
    if (inputs?.references?.some((r) => r.role === "Character"))
      throw new StoryboardError(
        "Choose portraits through Visible cast. Remove standalone Character inputs.",
      );
  }
  for (const [index, shot] of shots.entries()) {
    const selected = board.filmSettings?.find((s) => s.id === shot.settingId);
    if (shot.locked && selected) {
      const saved = savedLocks.get(shot.id);
      const raw = record(data.shots[index]).lockedSetting;
      const snapshot =
        !saved && raw !== undefined
          ? parseFilmSettings(projectId, [raw])?.[0]
          : saved?.lockedSetting;
      if (snapshot && snapshot.id !== selected.id)
        throw new StoryboardError(
          "Choose a locked view from the same Setting.",
        );
      shot.lockedSetting = snapshot ?? selected;
    }
    if (
      shot.viewId !== undefined &&
      (!selected ||
        (shot.viewId !== null &&
          !(shot.lockedSetting ?? selected).setting.views.some(
            (v) => v.id === shot.viewId,
          )))
    )
      throw new StoryboardError(
        `Shot ${index + 1}: choose a view from the selected Setting.`,
      );
    if (shot.settingId !== undefined && !selected)
      throw new StoryboardError(
        `Shot ${index + 1}: choose a Setting from this film or unlink it first.`,
      );
  }
  if (board.removedImageIds?.length) {
    const assigned = imageAssignments(board);
    const planning = new Set(board.planningImageIds);
    if (
      board.removedImageIds.some((id) => assigned.has(id) || planning.has(id))
    )
      throw new StoryboardError(
        "Unlink removed references from shots, defaults, Cast and planning first.",
      );
  }
  return withWanDurations(board);
}
function lockedCast(board: Storyboard, shot: Shot) {
  const speakers = board.brief.performances
    ?.filter((p) => p.shotId === shot.id)
    .map((p) => p.memberId);
  return JSON.stringify([
    shot.blocking,
    shot.blockingIssue,
    shot.newScene,
    shot.faceToFace,
    shot.portraitFirst,
    shot.settingIndex,
    shot.cast?.map((link) => {
      const member = shotMembers(board.cast ?? [], shot).find(
        (m) => m.id === link.memberId,
      );
      const { lockedName, ...assignment } = link;
      return [
        assignment,
        lockedName ?? member?.name,
        member && castDetails(member, link),
      ];
    }) ?? [],
    speakers?.some(Boolean) ? speakers : [],
    voiceInputs(effectiveInputs(board, shot).voices),
  ]);
}
export function saveStoryboard(
  projectId: string,
  data: Record<string, unknown>,
): Storyboard {
  const board = parseBoard(data, projectId);
  const current = readStoryboard(projectId);
  if (current.revision !== board.revision)
    throw new StoryboardConflict(
      "The storyboard changed. Reload to view the latest saved revision.",
    );
  const assignments = imageAssignments({ ...board, filmSettings: undefined });
  for (const { id, setting } of current.filmSettings ?? []) {
    if (
      !board.filmSettings?.some((s) => s.id === id) &&
      setting.views.some((view) => assignments.has(view.id))
    )
      throw new StoryboardError(
        `Unlink views of ${setting.name} before removing this Setting.`,
      );
  }
  for (const [index, previous] of current.shots.entries()) {
    if (!previous.locked) continue;
    const next = board.shots.find((s) => s.id === previous.id);
    if (
      (previous.settingId && !next) ||
      (next?.locked &&
        (previous.settingId !== next.settingId ||
          previous.viewId !== next.viewId))
    )
      throw new StoryboardError(
        `Unlock shot ${index + 1} before changing its Setting.`,
      );
    if (next?.locked)
      for (const link of next.cast ?? []) {
        const prior = previous.cast?.find((l) => l.memberId === link.memberId);
        const name =
          prior?.lockedName ??
          current.cast?.find((m) => m.id === link.memberId)?.name;
        if (name !== board.cast?.find((m) => m.id === link.memberId)?.name)
          link.lockedName ??= name;
      }
    if (
      (!next &&
        (previous.cast?.length ||
          current.brief.performances?.some(
            (p) => p.shotId === previous.id && p.memberId,
          ))) ||
      (next?.locked &&
        lockedCast(current, previous) !== lockedCast(board, next))
    )
      throw new StoryboardError(
        `Unlock shot ${index + 1} before changing its cast.`,
      );
  }
  for (const [index, shot] of board.shots.entries()) {
    const issue = shotIssue({
      ...shot,
      profile: effectiveInputs(board, shot).profile,
    });
    if (issue) throw new StoryboardError(`Shot ${index + 1}: ${issue}`);
  }
  const portraits = new Set(
    [
      ...(board.cast ?? []),
      ...board.shots.flatMap((s) => s.frozenCast ?? []),
    ].flatMap((m) => m.portraitIds),
  );
  if (portraits.size) {
    const images = new Map(projectImages(projectId).map((i) => [i.id, i]));
    for (const id of portraits) {
      const image = images.get(id);
      if (!image || !existsSync(imagePath(projectId, image)))
        throw new StoryboardError(
          "A portrait is missing. Open Cast and unlink it or restore the image.",
        );
    }
  }
  board.revision++;
  // Editorial comparisons need the same optional fields as a reloaded cut.
  const content = JSON.stringify(board);
  db.prepare(
    "INSERT INTO storyboards(project_id,revision,content) VALUES(?,?,?) ON CONFLICT(project_id) DO UPDATE SET revision=excluded.revision,content=excluded.content",
  ).run(projectId, board.revision, content);
  return JSON.parse(content);
}
