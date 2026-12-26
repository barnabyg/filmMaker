import { h3Profile } from "../shared/h3.ts";
import type { Cut } from "../shared/film.ts";
import { isH3Film } from "../shared/production.ts";
import type { Project, Take } from "../shared/types.ts";
import { checkGraph, inventory, type Inventory } from "./capabilities.ts";
import { FilmError, films, startCut } from "./films.ts";
import type { WorkflowGraph } from "./generator.ts";
import { checkFiles } from "./production.ts";
import { readStoryboard } from "./storyboard.ts";
import { findTake, newTake, storedGraph, storeTake } from "./takes.ts";

export async function promoteDraft(
  project: Project,
  cutId: unknown,
  revision: unknown,
  jobId: unknown,
  retry?: Cut,
) {
  const { current, latest, retained } = films(project.id);
  if (
    !current ||
    current.id !== cutId ||
    current.pass !== "draft" ||
    !current.target ||
    latest?.id !== jobId ||
    (!retry &&
      latest?.approvedDraftId === current.id &&
      latest.status === "failed") ||
    !isH3Film(current.board) ||
    current.board.revision !== revision ||
    readStoryboard(project.id).revision !== revision
  )
    throw new FilmError(
      "Review the draft for the latest saved storyboard before rendering final.",
    );

  const { board, target } = current;
  const { width, height } = target;
  let catalog: Inventory | undefined;
  const verified = new Set<string>();
  const takeIds = [...current.takeIds];
  const jobs: { take: Take; graph: WorkflowGraph }[] = [];
  for (const [i, id] of current.takeIds.entries()) {
    const source = findTake(id);
    if (
      source?.status !== "ready" ||
      source.projectId !== project.id ||
      source.shotId !== board.shots[i].id ||
      source.profile !== h3Profile.id
    )
      throw new FilmError(`Shot ${i + 1}: Choose a ready H3 draft take.`);
    if (
      source.settings.width === width &&
      source.settings.height === height &&
      source.media?.width === width &&
      source.media.height === height
    )
      continue;
    const completed = retry && findTake(retry.takeIds[i]);
    if (completed?.status === "ready" && completed.draftTakeId === id) {
      takeIds[i] = completed.id;
      continue;
    }
    catalog ??= await inventory();
    const take = newTake(
      project,
      source.prompt,
      source.seed,
      { ...source.settings, width, height },
      {
        profile: source.profile,
        shotId: source.shotId,
        references: source.references,
        loras: source.loras,
      },
    );
    take.draftTakeId = id;
    // Freeze the submitted graph, including any sampler and model settings.
    const graph = storedGraph(id);
    Object.assign(graph["136"].inputs, { width, height });
    graph["92"].inputs.filename_prefix = `filmMaker/${take.id}`;
    await checkFiles(take, verified);
    checkGraph(graph, catalog, take.loras);
    jobs.push({ take, graph });
    takeIds[i] = take.id;
  }
  return startCut(project.id, () => {
    const now = films(project.id);
    if (
      readStoryboard(project.id).revision !== revision ||
      now.current?.id !== cutId ||
      now.latest?.id !== latest?.id
    )
      throw new FilmError(
        "The draft changed during preflight. Review it again.",
      );
    for (const job of jobs) storeTake(job.take, job.graph);
    return {
      projectId: project.id,
      board,
      settings: target,
      approvedDraftId: current.id,
      correctedFrom: retained?.id,
      takeIds,
      trims: current.trims,
      sourceOffsets: current.sourceOffsets,
      manualSelections: current.manualSelections,
      mix: current.mix,
      status: jobs.length ? "rendering" : "assembling",
    };
  });
}
