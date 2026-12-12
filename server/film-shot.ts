import type { Shot, Storyboard } from "../shared/storyboard.ts";
import type { Project, Take } from "../shared/types.ts";
import { projectImages } from "./assets.ts";
import { findTake } from "./takes.ts";
import { shotTake, checkFiles } from "./production.ts";
import { inventory, checkGraph } from "./capabilities.ts";
import { buildGraph } from "./generator.ts";
import { InputError } from "./http.ts";
import { randomInt } from "node:crypto";
type Source = { shot: Shot; take: Take; startFrame?: number };
function continueFrom(
  project: Project,
  link: NonNullable<Shot["continuation"]>,
  source?: Source,
) {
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
  if (
    frame >= (take.media?.frames ?? take.settings.frames) ||
    (link.takeId && take.status !== "ready")
  )
    throw Error("The selected source take or frame is unavailable.");

  return { shotId: link.shotId, takeId: take.id, frame };
}
export async function prepareShots(project: Project, board: Storyboard) {
  if (!board.shots.length) throw new InputError("Add a shot to the storyboard");
  const catalog = await inventory(),
    images = projectImages(project.id),
    sources = new Map<string, Source>(),
    verified = new Set<string>();
  const prepared: Take[] = [];
  for (const [i, shot] of board.shots.entries()) {
    try {
      const take = shotTake(project, board, shot, images, randomInt(2 ** 32));
      if (shot.continuation) {
        if (take.profile !== "wan-opening@1")
          throw Error("This workflow cannot continue from a source frame.");
        take.continuation = continueFrom(
          project,
          shot.continuation,
          sources.get(shot.continuation.shotId),
        );
        take.status = "waiting";
      }
      await checkFiles(take, verified);
      checkGraph(buildGraph(take), catalog);
      sources.set(shot.id, { shot, take });
      prepared.push(take);
    } catch (e) {
      throw new InputError(`Shot ${i + 1}: ${(e as Error).message}`);
    }
  }
  return prepared;
}
