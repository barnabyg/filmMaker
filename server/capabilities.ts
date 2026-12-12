import { checkFiles } from "./production.ts";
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
) {
  for (const { class_type, inputs } of Object.values(graph)) {
    if (!info[class_type])
      throw new InputError(`ComfyUI node unavailable: ${class_type}`);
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
  await checkFiles(take, verified);
  checkGraph(buildGraph(take), catalog, take.loras);
}
