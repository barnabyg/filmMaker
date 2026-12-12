import { checkFiles } from "./production.ts";
import { checkGraph, inventory } from "./capabilities.ts";
import { buildGraph } from "./generator.ts";
import { effectiveInputs } from "../shared/production.ts";
import { isDeepStrictEqual } from "node:util";
import { randomInt } from "node:crypto";
import { cutTimeline } from "../shared/film.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import type { Project } from "../shared/types.ts";
import { FilmError, films, startCut } from "./films.ts";
import { enqueue, findTake } from "./takes.ts";

export async function editFilm(
  project: Project,
  data: Record<string, unknown>,
) {
  const catalog = data.action === "retake" ? await inventory() : undefined;
  const { current, candidates } = films(project.id);
  if (!current || current.id !== data.cutId)
    throw new FilmError(
      "The current cut changed. Review the latest cut before editing.",
    );
  if (catalog && Array.isArray(data.shotIds)) {
    const verified = new Set<string>();
    for (const [i, shot] of current.board.shots.entries())
      if (data.shotIds.includes(shot.id)) {
        const source = findTake(current.takeIds[i]);
        if (!source)
          throw new FilmError(`Shot ${i + 1}: Source take unavailable`);
        try {
          await checkFiles(source, verified);
          checkGraph(buildGraph(source), catalog);
        } catch (e) {
          throw new FilmError(`Shot ${i + 1}: ${(e as Error).message}`);
        }
      }
  }
  return startCut(project.id, () => {
    if (films(project.id).current?.id !== data.cutId)
      throw new FilmError("The current cut changed during preflight.");
    const { board, settings } = current;
    let trims = current.trims;
    const takeIds = [...current.takeIds];
    const compareFirst =
      data.action === "retake" && data.selection === "compare";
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
      for (const [i, shot] of board.shots.entries()) {
        if (!ids.includes(shot.id)) continue;
        const source = findTake(takeIds[i]);
        if (source?.status !== "ready")
          throw new FilmError("The selected source take is unavailable.");

        const seed =
          data.seed === "same"
            ? source.seed
            : (source.seed + randomInt(1, 2 ** 32)) % 2 ** 32;
        const {
          id: _id,
          projectId: _projectId,
          status: _status,
          media: _media,
          error: _error,
          seed: _originalSeed,
          prompt,
          settings,
          ...inputs
        } = source;
        takeIds[i] = enqueue(project, prompt, seed, settings, {
          ...inputs,
          defer: true,
        }).id;
      }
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
    return {
      projectId: project.id,
      board,
      settings,
      takeIds,
      trims,
      compareFirst,
      status: data.action === "retake" ? "rendering" : "assembling",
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
