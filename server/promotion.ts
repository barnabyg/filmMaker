import type { Cut } from "../shared/film.ts";
import type { Project, Take } from "../shared/types.ts";
import { selectFinalTakes } from "./final-takes.ts";
import { checkGraph, inventory, type Inventory } from "./capabilities.ts";
import { FilmError, films, startCut } from "./films.ts";
import { finalGraph, type WorkflowGraph } from "./generator.ts";
import { checkFiles } from "./production.ts";
import { readStoryboard } from "./storyboard.ts";
import { storedGraph, storeTake } from "./takes.ts";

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
    current.board.revision !== revision ||
    readStoryboard(project.id).revision !== revision
  )
    throw new FilmError(
      "Review the draft for the latest saved storyboard before rendering final.",
    );

  const { board, target } = current;
  const selected = selectFinalTakes(project, current, target, retry);
  let catalog: Inventory | undefined;
  const verified = new Set<string>();
  const jobs: { take: Take; graph: WorkflowGraph }[] = [];
  for (const take of selected.jobs) {
    catalog ??= await inventory();
    const graph = finalGraph(storedGraph(take.draftTakeId), take);
    await checkFiles(take, verified);
    checkGraph(graph, catalog, take.loras);
    jobs.push({ take, graph });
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
      takeIds: selected.takeIds,
      trims: current.trims,
      sourceOffsets: current.sourceOffsets,
      manualSelections: current.manualSelections,
      mix: current.mix,
      status: jobs.length ? "rendering" : "assembling",
    };
  });
}
