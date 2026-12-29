import { checkTakeInputs } from "./production.ts";
import type { Take } from "../shared/types.ts";
import { backend, buildGraph, type WorkflowGraph } from "./generator.ts";
import { InputError } from "./http.ts";
interface NodeSpec {
  input?: {
    required?: Record<string, unknown[]>;
    optional?: Record<string, unknown[]>;
  };
}
export type Inventory = Record<string, NodeSpec>;
export async function inventory(): Promise<Inventory> {
  try {
    const res = await fetch(new URL("/object_info", backend), {
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) throw Error(String(res.status));
    return await res.json();
  } catch (error) {
    throw new InputError(
      `Cannot read ComfyUI node and model inventory: ${(error as Error).message}`,
    );
  }
}
const loaderFields: Record<string, string> = {
  UNETLoader: "unet_name",
  CLIPLoader: "clip_name",
  VAELoader: "vae_name",
  LoraLoaderModelOnly: "lora_name",
};
export function installedFiles(
  info: Inventory,
  node: string,
  field: string,
): string[] {
  const spec = info[node]?.input,
    definition = spec?.required?.[field] ?? spec?.optional?.[field];
  const options = Array.isArray(definition?.[0])
    ? definition[0]
    : (definition?.[1] as { options?: unknown[] } | undefined)?.options;
  return Array.isArray(options)
    ? options.filter((x): x is string => typeof x === "string")
    : [];
}
export function checkGraph(
  graph: WorkflowGraph,
  info: Inventory,
  loras: Take["loras"],
  voices?: Take["voices"],
) {
  if (voices?.length) {
    const inputs = info.MiniMaxH3ReferenceToVideo?.input?.optional;
    const audio = inputs?.ref_audios;
    const template = (
      audio?.[1] as
        | {
            template?: {
              prefix?: string;
              max?: number;
              input?: NodeSpec["input"];
            };
          }
        | undefined
    )?.template;
    if (
      !info.LoadAudio?.input?.required?.audio ||
      inputs?.audio_vae?.[0] !== "VAE" ||
      audio?.[0] !== "COMFY_AUTOGROW_V3" ||
      template?.prefix !== "ref_audio_" ||
      template.input?.required?.ref_audio?.[0] !== "AUDIO" ||
      !((template.max ?? 0) >= voices.length)
    ) {
      throw new InputError(
        `Voice references for ${voices.map((v) => v.name).join(", ")} need ComfyUI with LoadAudio and ${voices.length} standalone H3 audio input(s) and the audio VAE. Update ComfyUI or remove the voice references in Cast.`,
        { field: "references" },
      );
    }
  }
  for (const { class_type, inputs } of Object.values(graph)) {
    if (!info[class_type])
      throw new InputError(`ComfyUI node unavailable: ${class_type}`);
    const spec = info[class_type].input;
    for (const axis of ["width", "height"]) {
      const value = inputs[axis];
      if (typeof value !== "number") continue;
      const definition = spec?.required?.[axis] ?? spec?.optional?.[axis];
      const limits = definition?.[1] as
        | { min?: number; max?: number }
        | undefined;
      if (
        (limits?.min !== undefined && value < limits.min) ||
        (limits?.max !== undefined && value > limits.max)
      )
        throw new InputError(
          `${inputs.width} × ${inputs.height} is unsupported by ${class_type}. Choose a ${axis} from ${limits.min ?? 1} to ${limits.max ?? 4096} pixels.`,
          { field: "check" },
        );
    }
    const field = loaderFields[class_type];
    if (
      field &&
      !installedFiles(info, class_type, field).includes(String(inputs[field]))
    ) {
      const index =
        class_type === "LoraLoaderModelOnly"
          ? loras?.findIndex((lora) => lora.file === inputs[field])
          : undefined;
      throw new InputError(
        `ComfyUI file unavailable for ${class_type}: ${inputs[field]}`,
        {
          field:
            index !== undefined && index >= 0
              ? `lora-${index}-file`
              : "profile",
        },
      );
    }
  }
}

export async function checkTake(
  take: Take,
  catalog: Inventory,
  verified?: Set<string>,
) {
  await checkTakeInputs(take, verified);
  checkGraph(buildGraph(take), catalog, take.loras, take.voices);
}
