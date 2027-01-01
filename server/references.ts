import { beginTask } from "./activity.ts";
import { randomInt, randomUUID } from "node:crypto";
import { h3Profile } from "../shared/h3.ts";
import { libraryImages, type Binding } from "../shared/production.ts";
import { parseImageIds } from "./storyboard.ts";
import type { ImageAsset } from "../shared/opening.ts";
import {
  defaultReferenceQuality,
  referencePresets,
} from "../shared/opening.ts";
import { projectImages } from "./assets.ts";
import { checkGraph, inventory } from "./capabilities.ts";
import {
  downloadImage,
  locateReference,
  submitReference,
  backend,
  freeGenerator,
  referenceGraph,
} from "./generator.ts";
import {
  collectReference,
  guidedReference,
  saveGuidedReference,
  type SaveReference,
} from "./reference-submission.ts";
import { InputError } from "./http.ts";
import { qwen } from "./qwen.ts";
import { withReferenceRender } from "./takes.ts";

export async function resumeGuidedReference(projectId: string) {
  const pending = guidedReference(projectId);
  if (!pending) return;
  await withReferenceRender(async () => {
    try {
      await collectReference(
        projectId,
        pending,
        saveGuidedReference(projectId),
      );
      await freeGenerator("releasing Wan");
    } catch (error) {
      throw new InputError(
        `Could not recover ${pending.subject}. ${(error as Error).message}`,
      );
    }
  });
}

export function createReferences(
  projectId: string,
  { quality = defaultReferenceQuality, ...prompts }: Record<string, unknown>,
) {
  const preset = referencePresets.find((entry) => entry.quality === quality);
  if (!preset)
    throw new InputError("Choose low, medium or high reference image quality.");

  const jobs = h3Profile.roles
    .filter((role) => role in prompts)
    .map((role) => {
      const prompt = prompts[role];
      if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 12000)
        throw new InputError(
          `Enter a ${role} prompt of up to 12,000 characters.`,
        );
      return {
        role,
        subject: `${role} reference.png`,
        details: prompt.trim(),
        prompt: prompt.trim(),
      };
    });
  if (!jobs.length) throw new InputError("Choose a character or setting.");
  if (
    jobs.length +
      libraryImages(
        { removedImageIds: parseImageIds(prompts.removedImageIds) },
        projectImages(projectId),
      ).length !==
    2
  )
    throw new InputError(
      "The film images have changed. Reload the project and check the missing images.",
    );
  return renderBatch(projectId, jobs, preset);
}

export interface Picture {
  stillLife?: boolean;
  role: Binding["role"];
  subject: string;
  details: string;
}

function renderBatch<R extends Binding["role"]>(
  projectId: string,
  requests: (Picture & { role: R; prompt: string })[],
  preset: (typeof referencePresets)[number],
  onStart?: () => void,
  save?: SaveReference,
) {
  const jobs = requests.map(({ subject, role, prompt, details }) => {
    const id = randomUUID();
    const seed = randomInt(2 ** 32);
    const { width, height } = preset;
    return {
      id,
      subject,
      role,
      graph: referenceGraph(prompt, seed, id, preset),
      generated: {
        role,
        details,
        prompt,
        seed,
        width,
        height,
        profile: "wan-opening-still@1" as const,
      },
    };
  });
  return withReferenceRender(async () => {
    onStart?.();
    const task = beginTask("Preparing reference images");
    try {
      const catalog = await inventory();
      for (const job of jobs) checkGraph(job.graph, catalog, []);
      await qwen?.beforeSubmit(jobs[0].id);
      await freeGenerator("creating references");
      const created: { role: R; image: ImageAsset }[] = [];
      const errors: string[] = [];
      try {
        for (const { role, graph, subject, generated, id } of jobs) {
          task.update(
            `Generating reference image · ${role} · ${subject}`,
            "Wan 2.2 · Image",
          );
          const image = await collectReference(
            projectId,
            { id, subject, generated, backend },
            save,
            graph,
          );
          created.push({ role, image });
        }
      } catch (error) {
        const failed = jobs[created.length];
        errors.push(
          `Reference generation failed for ${failed.role} · ${failed.subject}. ${(error as Error).message}`,
        );
      } finally {
        try {
          task.update("Releasing Wan 2.2");
          await freeGenerator("releasing Wan");
        } catch (error) {
          errors.push(
            `Could not confirm Wan was unloaded. ${(error as Error).message}`,
          );
        }
      }
      // Return completed images even if the second render or cleanup failed.
      return { created, error: errors.join(" ") };
    } finally {
      task.stop();
    }
  });
}

export async function generatePictures(
  projectId: string,
  pictures: Picture[],
  onStart?: () => void,
  save?: SaveReference,
) {
  const framing = {
    Character: "Single portrait on a plain background",
    Setting: "Wide view of an empty location, no people",
    "Opening image": "Opening frame",
  };
  const jobs = pictures.map((p) => ({
    ...p,
    prompt: p.stillLife
      ? `Still life photograph, no people, show each object once. ${p.details}`
      : `${framing[p.role]}: ${p.subject}. ${p.details}`,
  }));
  const preset = referencePresets.find(
    (p) => p.quality === defaultReferenceQuality,
  );
  if (!preset) throw new InputError("Missing reference image preset.");
  const result = await renderBatch(
    projectId,
    jobs,
    preset,
    onStart,
    save ?? saveGuidedReference(projectId),
  );
  if (result.error) throw new InputError(result.error);
}

export async function generateStudioImage({
  kind,
  description,
  layout = "",
  features = "",
  appearance = "",
  costume = "",
}: Record<string, unknown>) {
  if (
    (kind !== "portrait" && kind !== "view") ||
    typeof description !== "string" ||
    !description.trim() ||
    description.length > 4000
  )
    throw new InputError("Describe a portrait or view first.");
  const framing =
    kind === "portrait"
      ? "Single portrait on a plain background"
      : "Wide view of an empty location, no people";
  const prompt = [description];
  const details = kind === "view" ? [layout, features] : [appearance, costume];
  for (const detail of details) {
    if (typeof detail !== "string" || detail.length > 4000)
      throw new InputError(
        kind === "view"
          ? "Layout and distinguishing features can each contain up to 4000 characters."
          : "Appearance and costume can each contain up to 4000 characters.",
      );
    if (detail.trim()) prompt.push(detail.trim());
  }
  const id = randomUUID();
  const graph = referenceGraph(
    `${framing}. ${prompt.join("\n")}`,
    randomInt(2 ** 32),
    id,
    referencePresets[0],
  );
  return withReferenceRender(async () => {
    const task = beginTask(`Generating ${kind}`);
    try {
      checkGraph(graph, await inventory(), []);
      await qwen?.beforeSubmit(id);
      await freeGenerator("creating references");
      try {
        const output = await locateReference(await submitReference(graph), id);
        const bytes = await downloadImage(output, () => {});
        return {
          filename: `${kind}.png`,
          src: `data:image/png;base64,${bytes.toString("base64")}`,
        };
      } finally {
        await freeGenerator("releasing Wan");
      }
    } catch (error) {
      throw new InputError(
        `Could not generate ${kind}. ${(error as Error).message}`,
      );
    } finally {
      task.stop();
    }
  });
}
