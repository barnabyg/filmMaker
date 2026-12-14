import { inputTarget } from "../shared/production.ts";
import { openingProfile } from "../shared/opening.ts";
import type { Shot, Storyboard } from "../shared/storyboard.ts";
import type { Project, Take } from "../shared/types.ts";

import { sourceFrame } from "./source-frame.ts";
import type { ExportFrame } from "../shared/types.ts";
import { cutTimeline, defaultExport } from "../shared/film.ts";
import { projectImages } from "./assets.ts";
import { findTake } from "./takes.ts";
import { shotTake } from "./production.ts";
import { inventory, checkTake } from "./capabilities.ts";
import { InputError } from "./http.ts";
import { randomInt } from "node:crypto";
type Source = { shot: Shot; take: Take; end: ExportFrame };
function continueFrom(
  project: Project,
  link: NonNullable<Shot["continuation"]>,
  source?: Source,
) {
  if (!source || source.shot.id !== link.shotId)
    throw new InputError(
      "Choose an earlier source shot for the continuation.",
      { field: "source-shot" },
    );
  const take = link.takeId ? findTake(link.takeId) : source.take;
  if (!take || take.projectId !== project.id || take.shotId !== link.shotId)
    throw new InputError(
      "The selected source take does not belong to the earlier shot.",
      { field: "source-take" },
    );
  const frame =
    link.frame === "cut-end" ? sourceFrame(take, source.end) : link.frame;
  if (
    frame >= (take.media?.frames ?? take.settings.frames) ||
    (link.takeId && take.status !== "ready")
  )
    throw new InputError("The selected source take or frame is unavailable.", {
      field:
        take.status !== "ready" && link.takeId
          ? "source-take"
          : link.frame === "cut-end"
            ? "source-frame"
            : "source-frame-number",
    });

  return {
    shotId: link.shotId,
    takeId: take.id,
    frame,
    binding: {
      pinnedTake: !!link.takeId,
      cutEnd: link.frame === "cut-end" ? source.end : undefined,
    },
  };
}
export async function prepareShots(
  project: Project,
  board: Storyboard,
  settings = defaultExport,
  focus?: string,
) {
  if (!board.shots.length) throw new InputError("Add a shot to the storyboard");
  const required = new Set<string>();
  if (focus) {
    let source = board.shots.find((s) => s.id === focus);
    if (!source) throw new InputError("Choose a shot in the storyboard");
    while (source && !required.has(source.id)) {
      required.add(source.id);
      const sourceId: string | undefined = source.continuation?.shotId;
      source = sourceId
        ? board.shots.find((s) => s.id === sourceId)
        : undefined;
    }
  }
  const catalog = await inventory(),
    images = projectImages(project.id),
    sources = new Map<string, Source>(),
    verified = new Set<string>();
  const prepared: Take[] = [];
  const size = board.filmPreset
    ? { width: settings.width, height: settings.height }
    : undefined;
  const timeline = cutTimeline({ board, settings });
  for (const [i, shot] of board.shots.entries()) {
    if (focus && !required.has(shot.id)) continue;
    try {
      if (timeline[i].frames < 1)
        throw new InputError("Duration is less than one export frame.", {
          field: "duration",
        });
      const take = shotTake(
        project,
        board,
        shot,
        images,
        randomInt(2 ** 32),
        size,
      );
      if (shot.continuation) {
        if (take.profile !== openingProfile.id)
          throw Error("This workflow cannot continue from a source frame.");
        take.continuation = continueFrom(
          project,
          shot.continuation,
          sources.get(shot.continuation.shotId),
        );
        take.status = "waiting";
      }
      await checkTake(take, catalog, verified);
      sources.set(shot.id, {
        shot,
        take,
        end: { frame: timeline[i].frames - 1, fps: settings.fps },
      });
      prepared.push(take);
    } catch (e) {
      throw new InputError(
        `Shot ${i + 1}: ${(e as Error).message}`,
        inputTarget(
          board,
          shot,
          e instanceof InputError && e.target ? e.target.field : "profile",
        ),
      );
    }
  }
  return prepared;
}
