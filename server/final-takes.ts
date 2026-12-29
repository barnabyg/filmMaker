import { existsSync } from "node:fs";
import { cutTimeline, type Cut, type ExportSettings } from "../shared/film.ts";
import { h3Profile } from "../shared/h3.ts";
import { sourceFrame } from "../shared/source-frame.ts";
import {
  openingProfile,
  textProfile,
  type Project,
  type Take,
  type Continuation,
} from "../shared/types.ts";
import { nativeMediaProblem } from "./media.ts";
import { FilmError } from "./films.ts";
import { findTake, newTake, takePath } from "./takes.ts";

function usesSource(take: Take, link?: Continuation) {
  return (
    take.continuation?.takeId === link?.takeId &&
    take.continuation?.frame === link?.frame
  );
}

function checkPin(
  link: Continuation,
  draft: Take,
  shot: number,
  { width, height }: ExportSettings,
) {
  const pinned = findTake(link.takeId);
  if (
    pinned?.status !== "ready" ||
    pinned.projectId !== draft.projectId ||
    pinned.shotId !== link.shotId ||
    !pinned.media ||
    !draft.openingImage
  )
    throw new FilmError(
      `Shot ${shot}: The pinned source is unavailable. Choose another take in Storyboard.`,
    );
  if (pinned.media.width < width || pinned.media.height < height)
    throw new FilmError(
      `Shot ${shot}: The pinned source take ${pinned.id} is ${pinned.media.width} × ${pinned.media.height}. The final needs ${width} × ${height}. In Storyboard, unpin the source or select a full-size take. Save and preview corrections before approving again.`,
    );
}

export function selectFinalTakes(
  project: Project,
  cut: Cut,
  target: ExportSettings,
  retry?: Cut,
) {
  const { width, height, fps } = target;
  const { shots } = cut.board;
  const timeline = cutTimeline(cut);
  const drafts = shots.map((shot, i) => {
    const draft = findTake(cut.takeIds[i]);
    if (
      draft?.status !== "ready" ||
      draft.projectId !== project.id ||
      draft.shotId !== shot.id ||
      ![h3Profile.id, openingProfile.id, textProfile.id].some(
        (p) => p === draft.profile,
      ) ||
      (draft.continuation && draft.profile !== openingProfile.id)
    )
      throw new FilmError(`Shot ${i + 1}: Choose a ready draft take.`);
    const issue = nativeMediaProblem(draft, cut.settings);
    if (issue) throw new FilmError(`Shot ${i + 1}: ${issue}`);
    return draft;
  });
  const jobs: (Take & { draftTakeId: string })[] = [];
  const finals = new Map<number, Take>();
  const visiting = new Set<number>();

  function binding(i: number): Continuation | undefined {
    const link = drafts[i].continuation;
    if (!link) return;
    // Older takes only recorded a concrete source. Never silently rebind those.
    if (link.binding?.pinnedTake !== false) {
      checkPin(link, drafts[i], i + 1, target);
      return link;
    }
    const index = shots.findIndex((s) => s.id === link.shotId);
    const selected = drafts[index];
    if (!selected) throw new FilmError(`Shot ${i + 1}: Missing draft source.`);
    const cutEnd = link.binding.cutEnd && {
      frame: timeline[index].sourceEnd - 1,
      fps,
    };
    const expected = cutEnd ? sourceFrame(selected, cutEnd) : link.frame;
    if (selected.id !== link.takeId || expected !== link.frame)
      throw new FilmError(
        `Shot ${i + 1} used frame ${link.frame} of take ${link.takeId}. The draft now calls for frame ${expected} of take ${selected.id}. Use Preview corrections to update this continuation, or select an explicit source in Storyboard.`,
      );
    const parent = select(index);
    const frame = cutEnd ? sourceFrame(parent, cutEnd) : link.frame;
    if (frame >= (parent.media?.frames ?? parent.settings.frames))
      throw new FilmError(
        `Shot ${i + 1}: Frame ${frame} is outside the final source. Choose another frame in Storyboard.`,
      );
    if (shots[i].locked && (parent.id !== link.takeId || frame !== link.frame))
      throw new FilmError(
        `Shot ${i + 1} is locked. Its source would change. Unlock it in Storyboard, save and preview corrections before approving again.`,
      );
    return {
      ...link,
      takeId: parent.id,
      frame,
      binding: { pinnedTake: false, cutEnd },
    };
  }

  // Playback can be reordered after rendering. Queue in dependency order while
  // retaining the approved playback order in the final cut.
  function select(i: number): Take {
    const known = finals.get(i);
    if (known) return known;
    if (visiting.has(i))
      throw new FilmError(
        `Shot ${i + 1}: Pin a source to break the continuation cycle.`,
      );
    visiting.add(i);
    const draft = drafts[i];
    const continuation = binding(i);
    visiting.delete(i);
    const completed = retry && findTake(retry.takeIds[i]);
    const reusable = [draft, completed].find(
      (take) =>
        take?.status === "ready" &&
        (take.id === draft.id || take.draftTakeId === draft.id) &&
        take.settings.width === width &&
        take.settings.height === height &&
        take.media?.width === width &&
        take.media.height === height &&
        usesSource(take, continuation) &&
        existsSync(takePath(take)),
    );
    if (reusable) {
      finals.set(i, reusable);
      return reusable;
    }
    const take = {
      ...newTake(
        project,
        draft.prompt,
        draft.seed,
        { ...draft.settings, width, height },
        {
          profile: draft.profile,
          shotId: draft.shotId,
          references: draft.references,
          cast: draft.cast,
          loras: draft.loras,
          openingImage: usesSource(draft, continuation)
            ? draft.openingImage
            : undefined,
          continuation,
        },
      ),
      draftTakeId: draft.id,
    };
    jobs.push(take);
    finals.set(i, take);
    return take;
  }

  const takeIds = shots.map((_, i) => select(i).id);
  return { takeIds, jobs };
}
