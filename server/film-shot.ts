import { voiceInputs } from "../shared/voice-reference.ts";
import { nativeMediaProblem } from "./media.ts";
import { isDeepStrictEqual } from "node:util";
import { existsSync } from "node:fs";
import { requireContinuity } from "./storyboard.ts";
import {
  automaticImages,
  effectiveInputs,
  inputTarget,
} from "../shared/production.ts";
import { openingProfile } from "../shared/opening.ts";
import type { Shot, Storyboard } from "../shared/storyboard.ts";
import type { Project, Take } from "../shared/types.ts";

import { sourceFrame } from "../shared/source-frame.ts";
import type { ExportFrame } from "../shared/types.ts";
import {
  fitsSource,
  cutTimeline,
  defaultExport,
  type Cut,
} from "../shared/film.ts";
import { projectImages } from "./assets.ts";
import { h3Profile } from "../shared/h3.ts";
import { inheritedGuidance, newTake, findTake, takePath } from "./takes.ts";
import { shotTake } from "./production.ts";
import { checkTiming } from "./sound-plan.ts";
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
function renderInputs(
  take: Take,
  board: Storyboard,
  shot: Shot,
): Record<string, unknown> {
  const {
    projectId,
    shotId,
    profile,
    prompt,
    settings,
    loras,
    references,
    continuation,
  } = take;
  return {
    "Shot identity": [projectId, shotId],
    "Workflow version": profile,
    Prompt: prompt,
    Cast: take.cast,
    "Voice references": voiceInputs(take.voices),
    "Render settings": settings,
    Adapters: (loras ?? []).map(({ file, stage, strength }) => ({
      file,
      stage,
      strength,
    })),
    "Ordered references": references?.map(({ role, image }) => [
      role,
      image.sha256,
    ]),
    // Retakes can inherit a generated still from another take. Only an
    // explicit storyboard binding is a changeable opening input.
    "Opening image":
      profile === openingProfile.id &&
      !continuation &&
      effectiveInputs(board, shot).references.length
        ? take.openingImage?.sha256
        : undefined,
    "Continuation source": continuation && {
      shotId: continuation.shotId,
      takeId: continuation.takeId,
      pinned: continuation.binding?.pinnedTake,
      followsEnd: !!continuation.binding?.cutEnd,
      frame: continuation.frame,
    },
  };
}
export async function prepareShots(
  project: Project,
  board: Storyboard,
  settings = defaultExport,
  focus?: string,
  sourceCut?: Cut,
  target?: typeof settings,
  replay = false,
) {
  if (!board.shots.length) throw new InputError("Add a shot to the storyboard");
  checkTiming(board, settings.fps, sourceCut);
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
  requireContinuity(board.shots, focus ? required : undefined);
  const catalog = await inventory(),
    images = projectImages(project.id),
    sources = new Map<string, Source>(),
    verified = new Set<string>();
  const candidates = new Map(
    sourceCut?.board.shots.map((shot, i) => [
      shot.id,
      { shot, id: sourceCut.takeIds[i], board: sourceCut.board },
    ]),
  );
  const prepared: Take[] = [];
  const impacts = [];
  const size = board.filmPreset
    ? { width: settings.width, height: settings.height }
    : undefined;
  const timeline = cutTimeline({
    board,
    settings,
    trims: sourceCut?.trims,
    sourceOffsets: sourceCut?.sourceOffsets,
  });
  for (const [i, shot] of board.shots.entries()) {
    if (focus && !required.has(shot.id)) continue;
    try {
      if (timeline[i].endFrame <= timeline[i].startFrame)
        throw new InputError("Duration is less than one export frame.", {
          field: "duration",
        });
      const candidate = candidates.get(shot.id);
      const previous = candidate && findTake(candidate.id);
      const take =
        replay && previous?.profile === h3Profile.id
          ? newTake(
              project,
              previous.prompt,
              previous.seed,
              previous.settings,
              inheritedGuidance(previous),
            )
          : shotTake(project, board, shot, images, randomInt(2 ** 32), size);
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
      if (previous?.draftTakeId && previous.profile === take.profile)
        take.draftTakeId = previous.draftTakeId;
      const before =
        previous &&
        candidate &&
        renderInputs(previous, candidate.board, candidate.shot);
      const changes = before
        ? Object.entries(renderInputs(take, board, shot))
            .filter(([key, value]) => !isDeepStrictEqual(before[key], value))
            .map(([key]) => key)
        : [];
      const compatible = !!before && !changes.length;
      if (previous && (sourceCut?.status === "ready" || compatible))
        take.seed = previous.seed;
      if (compatible && previous) {
        take.openingImage ??= previous.openingImage;
      }
      if (
        take.profile === openingProfile.id &&
        !take.openingImage &&
        !take.continuation &&
        !automaticImages(board, images)
      )
        throw new InputError(
          "Choose an opening image. Automatic image generation is off. Import a frame, allow generation in Create or switch to Wan text.",
          { field: "references" },
        );
      await checkTake(take, catalog, verified);
      if (
        target &&
        (target.width !== settings.width || target.height !== settings.height)
      )
        await checkTake(
          {
            ...take,
            settings: {
              ...take.settings,
              width: target.width,
              height: target.height,
            },
          },
          catalog,
          verified,
        );
      const selected =
        previous?.status === "ready" &&
        previous.media &&
        fitsSource(previous.media, settings.fps, timeline[i]) &&
        (!target || !nativeMediaProblem(previous, settings)) &&
        compatible &&
        existsSync(takePath(previous))
          ? previous
          : take;
      if (sourceCut?.status === "ready") {
        const render = selected !== previous;
        const reason = !render
          ? "Inputs unchanged"
          : !previous
            ? "New shot"
            : changes.length
              ? `${changes.join(", ")} changed`
              : "Selected footage unavailable or too short";
        const link = take.continuation;
        const source = link
          ? board.shots.findIndex((s) => s.id === link.shotId) + 1
          : 0;
        impacts.push({
          render,
          reason: link
            ? `${reason} · ${link.binding?.pinnedTake ? "Pinned to" : "Follows"} shot ${source}, ${link.binding?.cutEnd ? "last displayed frame" : `frame ${link.frame}`}`
            : reason,
        });
      }
      sources.set(shot.id, {
        shot,
        take: selected,
        end: {
          frame: timeline[i].sourceEnd - 1,
          fps: settings.fps,
        },
      });
      prepared.push(selected);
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
  return { takes: prepared, impacts };
}
