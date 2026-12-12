import { checkFiles } from "./production.ts";
import { checkGraph, inventory } from "./capabilities.ts";
import { buildGraph } from "./generator.ts";
import { effectiveInputs } from "../shared/production.ts";
import { isDeepStrictEqual } from "node:util";
import { randomInt } from "node:crypto";
import { continuationImpacts } from "./continuations.ts";
import { cutTimeline } from "../shared/film.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import type { Project } from "../shared/types.ts";
import { FilmError, films, startCut } from "./films.ts";
import { enqueue, findTake } from "./takes.ts";

export async function editFilm(
  project: Project,
  data: Record<string, unknown>,
) {
  const { current, candidates } = films(project.id);
  if (!current || current.id !== data.cutId)
    throw new FilmError(
      "The current cut changed. Review the latest cut before editing.",
    );

  const { board, settings } = current;
  let trims = current.trims;
  const takeIds = [...current.takeIds];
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
  } else if (data.action === "select") {
    const i = board.shots.findIndex((s) => s.id === data.shotId);
    if (
      i < 0 ||
      !candidates?.[board.shots[i].id]?.some((t) => t.id === data.takeId)
    )
      throw new FilmError("Choose an available take for this shot.");
    takeIds[i] = String(data.takeId);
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
  } else throw new FilmError("Unknown cut edit.");
  const draft = { ...current, takeIds, trims };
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
  if (jobs.size) {
    const catalog = await inventory(),
      verified = new Set<string>();
    for (const i of jobs) {
      const take = findTake(takeIds[i]);
      if (!take) throw new FilmError(`Shot ${i + 1}: Source take unavailable`);
      const update = updates.get(i);
      const prepared = update
        ? { ...take, openingImage: undefined, continuation: update.proposed }
        : take;
      try {
        await checkFiles(prepared, verified);
        checkGraph(buildGraph(prepared), catalog);
      } catch (e) {
        throw new FilmError(`Shot ${i + 1}: ${(e as Error).message}`);
      }
    }
  }
  return startCut(project.id, () => {
    if (films(project.id).current?.id !== current.id)
      throw new FilmError("The current cut changed during preflight.");
    const visiting = new Set<number>();
    function render(i: number) {
      if (!jobs.has(i)) return;
      if (visiting.has(i))
        throw new FilmError(
          "The selected continuations form a cycle. Keep a take or pin a source to break it.",
        );
      visiting.add(i);
      const shot = board.shots[i];
      const update = updates.get(i);
      if (update && !update.proposed.binding?.pinnedTake)
        render(update.source - 1);
      const take = findTake(takeIds[i]);
      if (take?.status !== "ready")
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
      takeIds[i] = enqueue(project, take.prompt, seed, take.settings, {
        profile: take.profile,
        shotId: shot.id,
        loras: take.loras,
        references: take.references,
        openingImage: update ? undefined : take.openingImage,
        continuation,
        defer: true,
      }).id;
      jobs.delete(i);
      visiting.delete(i);
    }
    for (const index of jobs) render(index);
    return {
      projectId: project.id,
      board,
      settings,
      takeIds,
      trims,
      compareFirst,
      status:
        marked.size || (impacts.length && data.continuations === "regenerate")
          ? "rendering"
          : "assembling",
    };
  });
}

export function assembleBoardEdit(projectId: string, board: Storyboard) {
  const { current, latest } = films(projectId);
  if (
    !current ||
    latest?.status === "rendering" ||
    latest?.status === "assembling" ||
    current.board.shots.length !== board.shots.length
  )
    return;
  const old = new Map(
    current.board.shots.map((shot, i) => [
      shot.id,
      { shot, id: current.takeIds[i] },
    ]),
  );
  const takeIds: string[] = [];
  for (const shot of board.shots) {
    const previous = old.get(shot.id);
    if (
      !previous ||
      !isDeepStrictEqual(
        effectiveInputs(current.board, previous.shot),
        effectiveInputs(board, shot),
      ) ||
      !isDeepStrictEqual({ ...previous.shot, duration: shot.duration }, shot)
    )
      return;
    takeIds.push(previous.id);
  }
  if (
    board.shots.every(
      (s, i) =>
        s.id === current.board.shots[i].id &&
        s.duration === current.board.shots[i].duration,
    )
  )
    return;
  startCut(projectId, () => ({
    projectId,
    board,
    settings: current.settings,
    takeIds,
    trims: current.trims,
    status: "assembling",
  }));
}
