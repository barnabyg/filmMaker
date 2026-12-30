import { promptContextIssue } from "./prompt-context.ts";
import { voicePrompt, voiceIssue } from "../shared/voice-reference.ts";
import { castPrompt } from "../shared/cast.ts";
import { nativePresets, nativeSize } from "../shared/native.ts";
import { readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import {
  categories,
  filmSize,
  effectiveInputs,
  inputRoles,
  maxReferenceDetails,
  maxTriggerLength,
  type Binding,
  type ProductionSettings,
  type ReferenceCard,
} from "../shared/production.ts";
import { takeTiming } from "../shared/storyboard.ts";
import { h3Profile } from "../shared/h3.ts";
import {
  openingProfile,
  type ImageAsset,
  type TakeLora,
} from "../shared/opening.ts";
import type { Project, Take } from "../shared/types.ts";
import {
  type CheckTarget,
  shotValidation,
  type Storyboard,
  type Shot,
} from "../shared/storyboard.ts";
import { voicePath } from "./voices.ts";
import { imagePath } from "./assets.ts";
import { InputError } from "./http.ts";
import { resolveReferences } from "./h3.ts";

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new InputError("Invalid production settings");
  return value as Record<string, unknown>;
}
function string(
  value: unknown,
  max = 255,
  label?: string,
  target?: CheckTarget,
) {
  if (typeof value !== "string" || value.length > max)
    throw new InputError(
      label
        ? `${label} must be at most ${max} characters`
        : "Invalid reference or workflow text",
      target,
    );
  return value;
}
export function dictionary<T>(
  input: unknown,
  parse: (v: unknown, key: string) => T,
) {
  if (input === undefined) return undefined;
  return Object.fromEntries(
    Object.entries(object(input)).map(([key, v]) => {
      if (
        !key.trim() ||
        key.length > 255 ||
        Object.hasOwn(Object.prototype, key) ||
        key === "prototype"
      )
        throw new InputError("Invalid library or scene name");
      return [key, parse(v, key)];
    }),
  );
}
export function parseCard(value: unknown, assetId: string): ReferenceCard {
  const card = object(value);
  const category = categories.find((x) => x === card.category);
  if (!category) throw new InputError("Choose a reference category");
  return {
    name: string(card.name),
    category,
    details: string(
      card.details,
      maxReferenceDetails,
      `Persistent details for ${card.name || assetId}`,
      { assetId, field: `card-${assetId}-details` },
    ),
    scenes: dictionary(card.scenes, (v) => string(v, 12000)) ?? {},
  };
}
function binding(value: unknown): Binding {
  const b = object(value),
    role = inputRoles.find((r) => r === b.role);
  if (!role) throw new InputError("Unknown workflow input role");
  return { role, imageId: string(b.imageId) };
}
function lora(value: unknown, index: number): TakeLora {
  const l = object(value);
  if (l.stage !== "high" && l.stage !== "low")
    throw new InputError("Choose a high or low noise stage", {
      field: `lora-${index}-stage`,
    });
  if (
    typeof l.strength !== "number" ||
    !Number.isFinite(l.strength) ||
    l.strength < 0 ||
    l.strength > 2
  )
    throw new InputError("Choose a LoRA stage and strength between 0 and 2", {
      field: `lora-${index}-strength`,
    });
  return {
    id: l.id === undefined ? undefined : string(l.id, 80),
    file: string(l.file, 1024),
    stage: l.stage,
    strength: l.strength,
    profile: string(l.profile),
    triggers: string(l.triggers ?? "", maxTriggerLength, "Trigger words", {
      field: `lora-${index}-triggers`,
    }),
  };
}
export function parseSettings(
  value: unknown,
  location: Omit<CheckTarget, "field">,
): ProductionSettings | undefined {
  try {
    return readSettings(value);
  } catch (e) {
    if (e instanceof InputError)
      throw new InputError(e.message, {
        ...location,
        field: e.target?.field ?? "profile",
      });
    throw e;
  }
}
function readSettings(value: unknown): ProductionSettings | undefined {
  if (value === undefined) return;
  const p = object(value);
  const result: ProductionSettings = {};
  if (p.profile !== undefined) result.profile = string(p.profile);
  if (p.nativePreset !== undefined) {
    const preset = nativePresets.find((id) => id === p.nativePreset);
    if (!preset) throw new InputError("Choose a native resolution preset");
    result.nativePreset = preset;
  }
  if (p.references !== undefined) {
    if (!Array.isArray(p.references) || p.references.length > 3)
      throw new InputError("Choose ordered reference inputs", {
        field: "references",
      });
    result.references = p.references.map(binding);
  }
  if (p.loras !== undefined) {
    if (!Array.isArray(p.loras) || p.loras.length > 32)
      throw new InputError("Choose up to 32 LoRA bindings", { field: "loras" });
    result.loras = p.loras.map(lora);
  }
  return result;
}
export function takePrompt(
  prompt: string,
  { cast, voices, setting }: Pick<Take, "cast" | "voices" | "setting">,
) {
  if (setting?.description) {
    const sound = prompt.indexOf("\n\noverall_soundscape:");
    const end = sound < 0 ? prompt.length : sound;
    prompt =
      prompt.slice(0, end) +
      "\nSetting · " +
      setting.description +
      "." +
      prompt.slice(end);
  }
  return voicePrompt(castPrompt(prompt, cast), voices, cast);
}
export function shotTake(
  project: Project,
  board: Storyboard,
  shot: Shot,
  images: ImageAsset[],
  seed: number,
  size = board.filmPreset ? filmSize(board, board.filmPreset) : undefined,
): Take {
  images = images.map((image) => ({
    ...image,
    name: board.library?.[image.id]?.name || image.name,
  }));
  const inputs = effectiveInputs(board, shot);
  const { profile, references, loras } = inputs;
  if (inputs.castError)
    throw new InputError(inputs.castError, { field: "references" });
  const voiceError = voiceIssue(board, shot, inputs.voices);
  if (voiceError) throw new InputError(voiceError, { field: "references" });
  const issue = shotValidation({ ...shot, profile });
  if (issue) throw new InputError(issue.message, { field: issue.field });
  for (const [index, lora] of loras.entries()) {
    const accelerator = openingProfile.loras.find((a) => a.file === lora.file);
    if (
      lora.profile !== profile ||
      profile === h3Profile.id ||
      (accelerator && profile !== openingProfile.id)
    )
      throw new InputError(
        "A selected LoRA is incompatible with this workflow. Change or omit the LoRA override.",
        { field: `lora-${index}-profile` },
      );
    if (accelerator && accelerator.stage !== lora.stage)
      throw new InputError(
        `Choose the ${accelerator.stage} noise stage for ${lora.file}`,
        {
          field: `lora-${index}-stage`,
        },
      );
  }
  const timing = takeTiming(profile, shot.duration, board.fullTakes);
  const take: Take = {
    id: randomUUID(),
    shotId: shot.id,
    projectId: project.id,
    status: "queued",
    profile,
    prompt: takePrompt(shot.prompt, inputs),
    voices: inputs.voices,
    cast: inputs.cast,
    setting: inputs.setting,
    seed,
    loras,
    settings: {
      ...timing,
      ...(size ?? nativeSize(profile, inputs.nativePreset)),
    },
  };
  if (profile === h3Profile.id) {
    take.references = resolveReferences(references, images, take.prompt);
  } else if (profile === openingProfile.id) {
    if (!references.length) return take;
    if (shot.continuation)
      throw new InputError(
        "A continuation uses its source frame. Omit reference images or change the transition to Cut.",
        { field: "references" },
      );
    if (references.length !== 1 || references[0].role !== "Opening image")
      throw new InputError(
        "Choose one opening image for the Wan opening workflow",
        { field: "references" },
      );
    take.openingImage = images.find((i) => i.id === references[0].imageId);
    if (!take.openingImage)
      throw new InputError("Opening image is missing from the project", {
        field: "reference-Opening-image",
      });
  } else if (references.length)
    throw new InputError(
      "The Wan text workflow requires zero reference images. Omit reference overrides.",
      { field: `reference-${references[0].role.replace(" ", "-")}` },
    );
  return take;
}
async function verifyFile(
  path: string,
  sha256: string,
  verified: Set<string>,
  message: string,
) {
  const key = `${path}:${sha256}`;
  if (verified.has(key)) return;
  try {
    const bytes = await readFile(path);
    if (createHash("sha256").update(bytes).digest("hex") !== sha256)
      throw Error("Reference changed");
    verified.add(key);
  } catch {
    throw new InputError(message, { field: "references" });
  }
}
export async function checkTakeInputs(
  take: Take,
  verified = new Set<string>(),
) {
  if (
    take.references?.some(
      ({ role, image }, slot) =>
        role === "Character" &&
        !take.cast?.some(
          (person) => person.picture === slot && person.portraitId === image.id,
        ),
    )
  )
    throw new InputError(
      "Choose every Character portrait through Visible cast.",
      { field: "references" },
    );
  const issue = promptContextIssue(take);
  if (issue) throw new InputError(issue, { field: "prompt" });
  for (const { name, asset } of take.voices ?? []) {
    await verifyFile(
      voicePath(take.projectId, asset),
      asset.sha256,
      verified,
      `Missing or changed voice reference for ${name}: ${asset.name}. Restore the file or replace it in Cast.`,
    );
  }
  return checkReferenceFiles(
    take.projectId,
    [take.openingImage, ...(take.references ?? []).map((r) => r.image)],
    verified,
  );
}
export async function checkReferenceFiles(
  projectId: string,
  images: (ImageAsset | undefined)[],
  verified = new Set<string>(),
) {
  for (const image of images)
    if (image)
      await verifyFile(
        imagePath(projectId, image),
        image.sha256,
        verified,
        `Missing or changed reference file: ${image.name}`,
      );
}
