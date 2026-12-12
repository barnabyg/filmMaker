import { openingProfile } from "../shared/opening.ts";
import type { Shot } from "../shared/storyboard.ts";
import { textProfile, type Project, type Take } from "../shared/types.ts";
import { projectImages } from "./assets.ts";
import { enqueue, findTake } from "./takes.ts";

export function enqueueShot(
  project: Project,
  shot: Shot,
  seed: number,
  source?: { take: Take; shot: Shot; startFrame?: number },
) {
  const workflow = [textProfile, openingProfile].find(
    (w) => w.id === shot.profile,
  );
  if (!workflow) throw Error("Select a supported rendering workflow.");
  if (workflow.id !== openingProfile.id) {
    if (shot.continuation)
      throw Error("This workflow cannot continue from a source frame.");
    return enqueue(
      project,
      shot.prompt,
      seed,
      { ...workflow.settings },
      { defer: true, shotId: shot.id },
    );
  }
  const strength = shot.loraStrength === undefined ? 1 : shot.loraStrength;
  const loras =
    strength === null
      ? []
      : openingProfile.loras.map((lora) => ({ ...lora, strength }));
  const options = { profile: workflow.id, shotId: shot.id, defer: true, loras };
  const link = shot.continuation;
  if (!link) {
    const openingImage = projectImages(project.id).find(
      (a) => a.id === shot.openingImageId,
    );
    if (!openingImage) throw Error("Choose a project opening image.");
    return enqueue(
      project,
      shot.prompt,
      seed,
      { ...workflow.settings },
      { ...options, openingImage },
    );
  }
  if (!source || source.shot.id !== link.shotId)
    throw Error("Choose an earlier source shot for the continuation.");
  const take = link.takeId ? findTake(link.takeId) : source.take;
  if (!take || take.projectId !== project.id || take.shotId !== link.shotId)
    throw Error(
      "The selected source take does not belong to the earlier shot.",
    );
  const fps = take.media?.fps ?? take.settings.fps;
  const frame =
    link.frame === "cut-end"
      ? (source.startFrame ?? 0) +
        Math.max(0, Math.ceil(source.shot.duration * fps) - 1)
      : link.frame;
  const continuation = { shotId: link.shotId, takeId: take.id, frame };
  return enqueue(
    project,
    shot.prompt,
    seed,
    { ...workflow.settings },
    { ...options, continuation },
  );
}
