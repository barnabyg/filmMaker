import { checkTake, inventory } from "./capabilities.ts";
import { editorialDraft, nextDelivery } from "./editorial.ts";
import { checkTiming } from "./sound-plan.ts";
import { editMix } from "./mix.ts";
import { readStoryboard } from "./storyboard.ts";
import { randomInt } from "node:crypto";
import { continuationImpacts } from "./continuations.ts";
import {
  fitsSource,
  cutTimeline,
  measuredH3Durations,
} from "../shared/film.ts";
import { h3Profile } from "../shared/h3.ts";
import { resolveVoices, voiceIssue } from "../shared/voice-reference.ts";
import { automaticPrompt } from "../shared/production.ts";
import type { Project, Take } from "../shared/types.ts";
import { FilmError, films, startCut } from "./films.ts";
import { inheritedGuidance, newTake, storeTake, findTake } from "./takes.ts";

export async function editFilm(
  project: Project,
  data: Record<string, unknown>,
) {
  const { current, candidates } = films(project.id);
  if (!current || current.id !== data.cutId)
    throw new FilmError(
      "The current cut changed. Review the latest cut before editing.",
    );

  const editorial =
    data.action === "storyboard"
      ? editorialDraft(current, readStoryboard(project.id), "manual")
      : undefined;
  if (
    data.action === "storyboard" &&
    (!editorial || editorial.board.revision !== data.revision)
  )
    throw new FilmError("The storyboard changed. Review the latest edit.");
  const { board, settings } = editorial ?? current;
  let trims = current.trims;
  let sourceOffsets = current.sourceOffsets;
  let mix = current.mix;
  const takeIds = [...(editorial ?? current).takeIds];
  const compareFirst = data.action === "retake" && data.selection === "compare";
  const marked = new Set<string>();
  if (data.action === "retake") {
    const ids = data.shotIds;
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      new Set(ids).size !== ids.length ||
      !ids.every((id) => board.shots.some((s) => s.id === id))
    )
      throw new FilmError("Select one or more shots in this cut.");
    if (
      !["same", "fresh"].includes(String(data.seed)) ||
      !["compare", "automatic"].includes(String(data.selection))
    )
      throw new FilmError("Select a seed and batch selection mode.");
    for (const id of ids) marked.add(id);
  } else if (data.action === "mix") {
    mix = editMix(current, data);
  } else if (data.action === "select") {
    const i = board.shots.findIndex((s) => s.id === data.shotId);
    if (
      i < 0 ||
      !candidates?.[board.shots[i].id]?.some((t) => t.id === data.takeId)
    )
      throw new FilmError("Choose an available take for this shot.");
    takeIds[i] = String(data.takeId);
  } else if (data.action === "offset") {
    const { shotId, offset } = data;
    if (
      typeof shotId !== "string" ||
      !board.shots.some((s) => s.id === shotId) ||
      typeof offset !== "number" ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      throw new FilmError(
        "Choose a shot and enter a nonnegative whole source offset in frames.",
      );
    sourceOffsets = { ...sourceOffsets, [shotId]: offset };
  } else if (data.action === "trim") {
    const i = board.shots.findIndex((s) => s.id === data.shotId);
    const { head, tail } = data;
    if (
      i < 0 ||
      typeof head !== "number" ||
      typeof tail !== "number" ||
      !Number.isInteger(head) ||
      !Number.isInteger(tail) ||
      head < 0 ||
      tail < 0 ||
      head + tail >= cutTimeline(current)[i].frames
    )
      throw new FilmError("Trim whole frames and keep at least one frame.");
    trims = { ...trims, [board.shots[i].id]: { head, tail } };
  } else if (!editorial) throw new FilmError("Unknown cut edit.");
  const draft = { ...current, board, takeIds, trims, sourceOffsets };
  if (board.fullTakes && data.action === "select") {
    const selected = findTake(String(data.takeId));
    if (selected)
      draft.h3Durations = {
        ...current.h3Durations,
        ...measuredH3Durations([selected]),
      };
  }
  checkTiming(board, settings.fps, draft);
  for (const [i, span] of cutTimeline(draft).entries()) {
    if (!span.offset) continue;
    const media = candidates?.[board.shots[i].id]?.find(
      (t) => t.id === takeIds[i],
    )?.media;
    if (!media || !fitsSource(media, settings.fps, span))
      throw new FilmError(
        `Shot ${i + 1}: The selected interval extends beyond the available footage.`,
      );
  }
  const impacts = compareFirst
    ? []
    : continuationImpacts(current, draft, marked);
  if (
    impacts.length &&
    data.continuations !== "keep" &&
    data.continuations !== "regenerate"
  )
    return { affected: impacts };
  const updates = new Map(
    (data.continuations === "regenerate" ? impacts : []).map((impact) => [
      impact.shot - 1,
      impact,
    ]),
  );
  const jobs = new Set(
    board.shots.flatMap((shot, i) =>
      marked.has(shot.id) || updates.has(i) ? [i] : [],
    ),
  );
  const saved = readStoryboard(project.id);
  const sources = new Map<number, Take>();
  if (jobs.size) {
    const catalog = await inventory(),
      verified = new Set<string>();
    for (const i of jobs) {
      const take = findTake(takeIds[i]);
      if (take?.status !== "ready")
        throw new FilmError(`Shot ${i + 1}: Source take unavailable`);
      const update = updates.get(i);
      const prepared = update
        ? { ...take, openingImage: undefined, continuation: update.proposed }
        : take;
      try {
        const shot = board.shots[i];
        let source = prepared;
        if (marked.has(shot.id) && take.profile === h3Profile.id) {
          // Keep the cut's script, speaker cues and picture order. Only
          // refresh recordings from the latest saved Cast.
          const bindings = { ...board, cast: saved.cast };
          const voices = resolveVoices(bindings, shot);
          const issue = voiceIssue(bindings, shot, voices);
          if (issue) throw new FilmError(issue);
          if (shot.manualPrompt) {
            source = { ...prepared, voices };
          } else if (voices || take.voices) {
            const performances = board.brief.performances?.filter(
              (p) => p.shotId === shot.id,
            );
            const prompt = automaticPrompt(shot.prompt, {
              performances,
              cast: take.cast,
              setting: take.setting,
              voices,
            });
            const previous = automaticPrompt(shot.prompt, {
              ...take,
              performances,
            });
            if (prompt !== previous && previous !== take.prompt)
              throw new FilmError(
                "The selected take uses a different script. Preview corrections before changing speakers.",
              );
            source = {
              ...prepared,
              voices,
              prompt: prompt === previous ? take.prompt : prompt,
            };
          }
        }
        await checkTake(source, catalog, verified);
        sources.set(i, source);
      } catch (e) {
        throw new FilmError(`Shot ${i + 1}: ${(e as Error).message}`);
      }
    }
  }
  return startCut(project.id, () => {
    if (
      films(project.id).current?.id !== current.id ||
      ((editorial || jobs.size) &&
        readStoryboard(project.id).revision !== saved.revision) ||
      (editorial && saved.revision !== board.revision)
    )
      throw new FilmError("The current cut changed during preflight.");
    const visiting = new Set<number>();
    const locked = new Set(
      readStoryboard(project.id)
        .shots.filter((s) => s.locked)
        .map((s) => s.id),
    );
    function render(i: number) {
      if (!jobs.has(i)) return;
      if (visiting.has(i))
        throw new FilmError(
          "The selected continuations form a cycle. Keep a take or pin a source to break it.",
        );
      visiting.add(i);
      const shot = board.shots[i];
      if (locked.has(shot.id))
        throw new FilmError(
          `Shot ${i + 1} is locked. Unlock it before rendering a replacement.`,
        );
      const update = updates.get(i);
      if (update && !update.proposed.binding?.pinnedTake)
        render(update.source - 1);
      const take = sources.get(i);
      if (!take)
        throw new FilmError("The selected source take is unavailable.");
      const seed =
        marked.has(shot.id) && data.seed === "fresh"
          ? (take.seed + randomInt(1, 2 ** 32)) % 2 ** 32
          : take.seed;
      let continuation = take.continuation;
      if (update) {
        continuation = { ...update.proposed };
        if (!continuation.binding?.pinnedTake)
          continuation.takeId = takeIds[update.source - 1];
      }
      const replacement = newTake(project, take.prompt, seed, take.settings, {
        ...inheritedGuidance(take),
        shotId: shot.id,
        openingImage: update ? undefined : take.openingImage,
        continuation,
      });
      replacement.draftTakeId = take.draftTakeId;
      storeTake(replacement);
      takeIds[i] = replacement.id;
      jobs.delete(i);
      visiting.delete(i);
    }
    for (const index of jobs) render(index);
    const manualSelections = new Set(current.manualSelections);
    if (data.action === "select" || data.action === "offset")
      manualSelections.add(String(data.shotId));
    if (!compareFirst) for (const id of marked) manualSelections.add(id);
    return {
      h3Durations: draft.h3Durations,
      observedMotion: current.observedMotion,
      manualSelections: [...manualSelections],
      projectId: project.id,
      board,
      settings,
      pass: current.pass,
      reviewDraft: current.reviewDraft,
      delivery: nextDelivery(current),
      target: current.target,
      correctedFrom: current.correctedFrom,
      takeIds,
      trims,
      sourceOffsets,
      mix,
      compareFirst,
      status:
        marked.size || (impacts.length && data.continuations === "regenerate")
          ? "rendering"
          : "assembling",
    };
  });
}
