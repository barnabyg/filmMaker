import { randomInt, randomUUID } from "node:crypto";
import { h3Profile, type TakeReference } from "../shared/h3.ts";
import { importImage, projectImages } from "./assets.ts";
import { checkGraph, inventory } from "./capabilities.ts";
import { freeGenerator, referenceGraph, renderReference } from "./generator.ts";
import { InputError } from "./http.ts";
import { qwen } from "./qwen.ts";
import { withReferenceRender } from "./takes.ts";

export function createReferences(
  projectId: string,
  prompts: Record<string, unknown>,
) {
  const jobs = h3Profile.roles
    .filter((role) => role in prompts)
    .map((role) => {
      const prompt = prompts[role];
      if (typeof prompt !== "string" || !prompt.trim() || prompt.length > 12000)
        throw new InputError(
          `Enter a ${role} prompt of up to 12,000 characters.`,
        );
      const id = randomUUID();
      return {
        role,
        id,
        graph: referenceGraph(prompt.trim(), randomInt(2 ** 32), id),
      };
    });
  if (!jobs.length || jobs.length + projectImages(projectId).length !== 2)
    throw new InputError(
      "The reference library has changed. Reload the project and check the missing images.",
    );
  return withReferenceRender(async () => {
    const catalog = await inventory();
    for (const job of jobs) checkGraph(job.graph, catalog, []);
    await qwen?.beforeSubmit(jobs[0].id);
    await freeGenerator("creating references");
    const created: TakeReference[] = [];
    const errors: string[] = [];
    try {
      for (const { role, graph } of jobs) {
        const bytes = await renderReference(graph);
        const image = await importImage(
          projectId,
          `${role} reference.png`,
          bytes,
        );
        created.push({ role, image });
      }
    } catch (error) {
      errors.push(`Reference generation failed. ${(error as Error).message}`);
    } finally {
      try {
        await freeGenerator("releasing Wan");
      } catch (error) {
        errors.push(
          `Could not confirm Wan was unloaded. ${(error as Error).message}`,
        );
      }
    }
    // Return completed images even if the second render or cleanup failed.
    return { created, error: errors.join(" ") };
  });
}
