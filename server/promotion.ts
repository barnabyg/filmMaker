import { pendingPromotion, type Cut } from "../shared/film.ts";
import { automaticOption } from "../shared/automatic.ts";
import { availability } from "./automatic.ts";
import type { Project, Take } from "../shared/types.ts";
import { selectFinalTakes } from "./final-takes.ts";
import { checkGraph, inventory, type Inventory } from "./capabilities.ts";
import { editorialSettings, nextDelivery } from "./editorial.ts";
import { FilmError, films, startCut } from "./films.ts";
import { finalGraph, type WorkflowGraph } from "./generator.ts";
import { checkTakeInputs } from "./production.ts";
import { readStoryboard } from "./storyboard.ts";
import { storedGraph, storeTake } from "./takes.ts";

export async function promoteDraft(
  project: Project,
  cutId: unknown,
  revision: unknown,
  jobId: unknown,
  retry?: Cut,
  automatic = false,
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
    current.board.revision !== (retry?.board.revision ?? revision) ||
    readStoryboard(project.id).revision !== revision
  )
    throw new FilmError(
      "Review the draft for the latest saved storyboard before rendering final.",
    );

  const { board, target } = current;
  const run = automatic ? current.repair : undefined;
  if (automatic) {
    const option = automaticOption(
      availability(),
      board,
      current.settings,
      target,
    );
    if (
      !option.id ||
      option.id !== current.automatic?.qualification ||
      !run?.passed ||
      run.attention
    )
      throw new FilmError(
        option.reason ??
          "Automatic qualification changed. Review the draft manually.",
      );
  } else if (
    current.automatic &&
    latest?.id === current.id &&
    !current.repair?.attention
  )
    throw new FilmError("Automatic final promotion is already in progress.");
  const selected = selectFinalTakes(project, current, target, retry);
  let catalog: Inventory | undefined;
  const verified = new Set<string>();
  const jobs: { take: Take; graph: WorkflowGraph }[] = [];
  for (const take of selected.jobs) {
    catalog ??= await inventory();
    try {
      const graph = finalGraph(storedGraph(take.draftTakeId), take);
      await checkTakeInputs(take, verified);
      checkGraph(graph, catalog, take.loras, take.voices);
      jobs.push({ take, graph });
    } catch (error) {
      const shot = selected.takeIds.indexOf(take.id) + 1;
      throw new FilmError(`Shot ${shot}: ${(error as Error).message}`);
    }
  }
  return startCut(project.id, () => {
    const now = films(project.id);
    if (
      readStoryboard(project.id).revision !== revision ||
      (automatic && !pendingPromotion(now.latest)) ||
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
      delivery: nextDelivery(current),
      automatic:
        current.automatic && run?.passed
          ? {
              qualification: current.automatic.qualification,
              startedAt: current.automatic.startedAt,
              draft: {
                finishedAt: current.finishedAt ?? Date.now(),
                peakVram: current.automatic.peakVram,
                verdict: run.passed,
              },
            }
          : undefined,
      repair: run
        ? { ceiling: run.ceiling, decisions: run.decisions }
        : undefined,
      correctedFrom: retained?.id,
      takeIds: selected.takeIds,
      ...editorialSettings(current),
      status: jobs.length ? "rendering" : "assembling",
    };
  });
}
