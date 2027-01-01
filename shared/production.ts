import { preferredView, shotSetting, shotViewId } from "./film-settings.ts";
import { resolveVoices, voiceInputs, voicePrompt } from "./voice-reference.ts";
import { resolveCast, castPrompt } from "./cast.ts";
import { h3Profile } from "./h3.ts";
import { renderSpeech } from "./dialogue.ts";
import {
  h3Size,
  nativeSize,
  type FilmPreset,
  type NativePreset,
} from "./native.ts";
import type {
  CheckTarget,
  InputScope,
  Shot,
  Storyboard,
} from "./storyboard.ts";
import { openingProfile, type ImageAsset, type TakeLora } from "./opening.ts";
import { textProfile, type Take } from "./types.ts";
export const maxReferenceDetails = 12000;
export const maxTriggerLength = 2000;
export const filmImageCategories = [
  "Opening image",
  "Prop",
  "Costume",
  "Style",
] as const;
export const categories = [
  ...filmImageCategories,
  "Character",
  "Location",
] as const;
export type Category = (typeof categories)[number];
export interface ReferenceCard {
  name: string;
  category: Category;
  details: string;
  scenes: Record<string, string>;
}
export function generatedCard({
  name,
  generated,
}: ImageAsset): ReferenceCard | undefined {
  if (!generated) return;
  return {
    name,
    category: generated.role === "Setting" ? "Location" : generated.role,
    details: generated.details,
    scenes: {},
  };
}
export const inputRoles = ["Opening image", "Character", "Setting"] as const;
export function imageAssignments(board: Storyboard) {
  const assignments = new Map<string, string>();
  function record(settings: ProductionSettings | undefined, source: string) {
    for (const binding of settings?.references ?? [])
      assignments.set(binding.imageId, source);
  }
  record(board.defaults, "project defaults");
  for (const [scene, settings] of Object.entries(board.scenes ?? {}))
    record(settings, `scene ${scene}`);
  board.shots.forEach((shot, index) => {
    const source = `shot ${index + 1}`;
    record(shot.inputs, source);
    if (shot.openingImageId) assignments.set(shot.openingImageId, source);
  });
  for (const member of board.cast ?? []) {
    for (const id of member.portraitIds)
      assignments.set(id, `Cast (${member.name})`);
  }
  for (const { setting } of board.filmSettings ?? []) {
    for (const view of setting.views)
      assignments.set(view.id, `Setting (${setting.name})`);
  }
  return assignments;
}

// Keep the source assets available to historical takes and film revisions.
export function libraryImages(
  board: Pick<Storyboard, "removedImageIds" | "filmSettings" | "cast">,
  images: ImageAsset[],
) {
  const removed = new Set(board.removedImageIds);
  const portraits = new Set(board.cast?.flatMap((m) => m.portraitIds));
  const selectedViews = new Set(
    board.filmSettings?.flatMap((item) => item.setting.views.map((v) => v.id)),
  );
  return images.filter(
    (image) =>
      !removed.has(image.id) &&
      (image.origin !== "portrait" || portraits.has(image.id)) &&
      (image.origin !== "setting" || selectedViews.has(image.id)),
  );
}

// Projects saved before planning selection made the entire library available.
export function selectedImageIds(board: Storyboard, images: ImageAsset[]) {
  return (
    board.planningImageIds ??
    libraryImages(board, images).map((image) => image.id)
  );
}

export function planningImages(board: Storyboard, images: ImageAsset[]) {
  images = libraryImages(board, images);
  const chosen = new Set([
    ...(board.filmSettings ?? []).map(preferredView),
    ...(board.cast ?? []).map((m) => m.defaultPortraitId),
    ...board.shots.flatMap((s) => [
      s.viewId,
      ...(s.cast ?? []).flatMap((l) => (l.textOnly ? [] : [l.portraitId])),
    ]),
  ]);
  images = images.filter((i) => !i.origin || chosen.has(i.id));
  if (!board.planningImageIds) return images;
  const selected = new Set([
    ...board.planningImageIds,
    ...(board.cast ?? []).flatMap(
      (m) => m.character?.portraits.map((p) => p.id) ?? [],
    ),
    ...(board.filmSettings ?? []).flatMap((p) =>
      p.setting.views.map((v) => v.id),
    ),
  ]);
  return images.filter((image) => selected.has(image.id));
}

export function automaticImages(board: Storyboard, images: ImageAsset[]) {
  return (
    board.allowImageGeneration ??
    (board.defaults?.profile !== textProfile.id &&
      libraryImages(board, images).every(
        (image) => image.generated || image.generatedForTake,
      ))
  );
}

export interface Binding {
  role: (typeof inputRoles)[number];
  imageId: string;
}
export interface ProductionSettings {
  profile?: string;
  nativePreset?: NativePreset;
  references?: Binding[];
  loras?: TakeLora[];
}
export function inputTarget(
  board: Storyboard,
  shot: Shot,
  field: string,
): CheckTarget {
  const key = field.startsWith("lora")
    ? "loras"
    : field.startsWith("reference")
      ? "references"
      : field === "profile"
        ? "profile"
        : undefined;
  if (!key) return { field, shotId: shot.id };
  const own = key === "profile" ? shot.profile : shot.inputs?.[key];
  const legacy =
    (key === "references" && shot.openingImageId) ||
    (key === "loras" && shot.loraStrength !== undefined);
  const scene = board.scenes?.[shot.scene ?? ""];
  const scope: InputScope =
    own || legacy
      ? "shot"
      : scene?.[key]
        ? "scene"
        : board.defaults?.[key]
          ? "project"
          : "shot";
  const settings =
    scope === "scene"
      ? scene
      : scope === "project"
        ? board.defaults
        : shot.inputs;
  return {
    field: key !== "profile" && !settings?.[key] ? key : field,
    scope,
    shotId: shot.id,
  };
}
export function shotProfile(board: Storyboard, shot: Shot) {
  return (
    shot.profile ||
    board.scenes?.[shot.scene || ""]?.profile ||
    board.defaults?.profile ||
    textProfile.id
  );
}

// A workflow can change at shot, scene or project level.
export function withWanDurations(board: Storyboard): Storyboard {
  if (!board.fullTakes) return board;
  return {
    ...board,
    shots: board.shots.map((shot) =>
      shot.duration !== 5 && shotProfile(board, shot) !== h3Profile.id
        ? { ...shot, duration: 5 }
        : shot,
    ),
  };
}

export function automaticPrompt(
  prompt: string,
  {
    cast,
    voices,
    setting,
    performances,
  }: Pick<Take, "cast" | "voices" | "setting"> &
    Pick<Storyboard["brief"], "performances">,
) {
  if (performances?.length) prompt = renderSpeech(prompt, performances, cast);
  if (setting?.description) {
    const heading = "\n[Shot 1] ";
    const place = setting.description.replace(/[.]+$/, "");
    const opening = /^(\[Shot 1\] )?The scene opens in (<Subject \d+>)\./m;
    if (opening.test(prompt))
      prompt = prompt.replace(
        opening,
        (_, prefix, subject) =>
          `${prefix ?? ""}The scene opens in ${subject} (${place}).`,
      );
    else if (prompt.includes(heading))
      prompt = prompt.replace(
        heading,
        () => `${heading}The setting is ${place}.\n`,
      );
    else prompt = `${prompt}\nSetting · ${place}.`;
  }
  return voicePrompt(castPrompt(prompt, cast), voices, cast);
}

type ShotInputs = ReturnType<typeof effectiveInputs>;

export function takePrompt(shot: Shot, inputs: ShotInputs) {
  if (inputs.profile === h3Profile.id && shot.manualPrompt)
    return shot.manualPrompt.text;
  return automaticPrompt(shot.prompt, inputs);
}

// Replacing media can leave the generated wording and slot numbers identical.
export function promptSource(shot: Shot, inputs: ShotInputs) {
  return JSON.stringify([
    automaticPrompt(shot.prompt, inputs),
    inputs.references.map(({ role, imageId }) => [role, imageId]),
    voiceInputs(inputs.voices),
    inputs.cast?.map(({ memberId, picture }) => [memberId, picture]),
    inputs.setting?.id,
  ]);
}

export function screenGuidance(shot: Shot, inputs: ShotInputs) {
  if (!shot.blocking || inputs.profile !== h3Profile.id) return;
  return castPrompt("", inputs.cast).trim() || undefined;
}
export function staleScreenGuidance(shot: Shot, inputs: ShotInputs) {
  const guidance = screenGuidance(shot, inputs);
  return !!(
    shot.manualPrompt &&
    shot.blocking &&
    inputs.profile === h3Profile.id &&
    (guidance
      ? shot.manualPrompt.text.split(guidance).length !== 2
      : shot.manualPrompt.managedCast &&
        shot.manualPrompt.text.includes(shot.manualPrompt.managedCast))
  );
}
export function promptNeedsReview(shot: Shot, inputs: ShotInputs) {
  return (
    inputs.profile === h3Profile.id &&
    !!shot.manualPrompt &&
    shot.manualPrompt.source !== promptSource(shot, inputs)
  );
}

export function effectiveInputs(board: Storyboard, shot: Shot) {
  const defaults = board.defaults ?? {};
  const scene = board.scenes?.[shot.scene || ""] ?? {};
  const profile = shotProfile(board, shot);
  const opening = profile === openingProfile.id;
  const pair: TakeLora[] =
    opening && shot.loraStrength !== null
      ? openingProfile.loras.map((l) => ({
          ...l,
          profile,
          strength: shot.loraStrength ?? 1,
          triggers: "",
        }))
      : [];
  const place = shotSetting(board.filmSettings, shot);
  const viewId = shotViewId(place, shot);
  const view = place?.setting.views.find((v) => v.id === viewId);
  let references: Binding[] =
    shot.inputs?.references ??
    (shot.openingImageId
      ? [{ role: "Opening image", imageId: shot.openingImageId }]
      : undefined) ??
    scene.references ??
    defaults.references ??
    [];
  if (view && profile === h3Profile.id) {
    references = references.filter((r) => r.role !== "Setting");
    references = [...references, { role: "Setting", imageId: view.id }];
  }
  const setting = place
    ? {
        id: place.id,
        revisionId: place.setting.revisionId,
        viewId: view?.id,
        description:
          view?.generated && !place.setting.layout && !place.setting.features
            ? ""
            : [
                place.setting.name,
                place.setting.layout,
                place.setting.features,
                view?.description,
              ]
                .filter(Boolean)
                .join(", "),
      }
    : undefined;
  return {
    profile,
    setting,
    performances:
      profile === h3Profile.id
        ? board.brief.performances?.filter((p) => p.shotId === shot.id)
        : undefined,
    voices: profile === h3Profile.id ? resolveVoices(board, shot) : undefined,
    nativePreset:
      board.filmPreset ??
      shot.inputs?.nativePreset ??
      scene.nativePreset ??
      defaults.nativePreset ??
      "default",
    ...resolveCast(board.cast ?? [], shot, profile, references),
    ...(viewId && !view
      ? { castError: "Choose a linked view from this Setting." }
      : view && profile !== h3Profile.id
        ? {
            castError:
              "Wan cannot use a separate Setting view. Choose Text only for this view or switch to H3.",
          }
        : {}),
    loras:
      shot.inputs?.loras ??
      (shot.loraStrength !== undefined ? pair : undefined) ??
      scene.loras ??
      defaults.loras ??
      pair,
  };
}

function filmProfiles(board: Storyboard) {
  const profiles = new Set(
    board.shots.map((shot) => effectiveInputs(board, shot).profile),
  );
  if (!profiles.size) profiles.add(board.defaults?.profile || textProfile.id);
  return profiles;
}

export function isH3Film(board: Storyboard) {
  const profiles = filmProfiles(board);
  return profiles.size === 1 && profiles.has(h3Profile.id);
}

// Use one size across all workflows in a film.
export function filmSize(
  board: Storyboard,
  preset: FilmPreset,
  direct = false,
) {
  if (board.h3Resolution && isH3Film(board))
    return h3Size(preset, board.h3Resolution) ?? { width: 0, height: 0 };
  return presetSize(board, preset, direct);
}

export function presetSize(
  board: Storyboard,
  preset: FilmPreset,
  direct = false,
) {
  const profiles = filmProfiles(board);
  // With no workflow selected, commit to a size all possible shots can use.
  if (direct && !board.shots.length && !board.defaults?.profile) {
    profiles.add(openingProfile.id);
    profiles.add(h3Profile.id);
  }
  return Array.from(profiles, (profile) => nativeSize(profile, preset)).reduce(
    (a, b) => (a.width <= b.width ? a : b),
  );
}
