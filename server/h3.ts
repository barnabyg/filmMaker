import audioReference from "../profiles/h3-ref2va-v3.json" with {
  type: "json",
};
import thirdReference from "../profiles/h3-ref2va-v2.json" with {
  type: "json",
};
import template from "../profiles/h3-ref2va-v1.json" with { type: "json" };
import {
  pictureValidation,
  h3Profile,
  voiceLimitMessage,
  type PictureAssignment,
  type TakeReference,
} from "../shared/h3.ts";
import type { ImageAsset } from "../shared/opening.ts";
import type { Take } from "../shared/types.ts";
import { InputError } from "./http.ts";
import type { WorkflowGraph } from "./generator.ts";

export function resolveReferences(
  input: unknown,
  images: ImageAsset[],
  prompt: string,
): TakeReference[] {
  const assignments: PictureAssignment[] = [];
  if (Array.isArray(input)) {
    for (const item of input) {
      const role = h3Profile.roles.find((role) => role === item?.role);
      if (!role || typeof item?.imageId !== "string")
        throw new InputError(
          "Choose a Character or Setting role and a project image.",
          { field: "references" },
        );
      assignments.push({ role, imageId: item.imageId });
    }
  }
  const issue = pictureValidation(assignments, prompt);
  if (issue) throw new InputError(issue.message, { field: issue.field });
  return assignments.map(({ role, imageId }) => {
    const image = images.find((a) => a.id === imageId);
    if (!image)
      throw new InputError(
        `Choose a project image for the ${role.toLowerCase()} reference.`,
        { field: `reference-${role}` },
      );
    return { role, image };
  });
}
export const h3AudioLoaders = ["141", "142", "143"] as const satisfies {
  length: typeof h3Profile.maxVoices;
};
export const h3Loaders = ["137", "139", "140"] as const;
export function h3Graph(take: Take): WorkflowGraph {
  const nodes: WorkflowGraph = structuredClone(template);
  if (!take.references?.length || take.references.length > h3Loaders.length)
    throw Error("Expected one to three H3 references");
  if (take.references.length === 1) {
    delete nodes["136"].inputs["ref_images.ref_image_1"];
    delete nodes[h3Loaders[1]];
  }
  if (take.references.length === 3) {
    Object.assign(nodes, structuredClone(thirdReference));
    nodes["136"].inputs["ref_images.ref_image_2"] = [h3Loaders[2], 0];
  }
  take.voices?.forEach(({ asset }, i) => {
    const id = h3AudioLoaders[i];
    if (!id)
      throw Error(`${voiceLimitMessage} Split the shot or remove a recording.`);
    nodes[id] = structuredClone(audioReference["141"]);
    nodes[id].inputs.audio = asset.sha256;
    nodes["136"].inputs[`ref_audios.ref_audio_${i}`] = [id, 0];
  });
  take.references.forEach((ref, i) => {
    nodes[h3Loaders[i]].inputs.image = ref.image.sha256;
  });
  Object.assign(nodes["136"].inputs, {
    prompt: take.prompt,
    width: take.settings.width,
    height: take.settings.height,
    length: take.settings.frames,
  });
  nodes["129"].inputs.noise_seed = take.seed;
  nodes["130"].inputs.fps = take.settings.fps;
  nodes["92"].inputs.filename_prefix = `filmMaker/${take.id}`;
  return nodes;
}
