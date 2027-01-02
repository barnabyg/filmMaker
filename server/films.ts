import { checkTiming } from "./sound-plan.ts";
import { beginTask } from "./activity.ts";
import { automaticOption } from "../shared/automatic.ts";
import { availability } from "./automatic.ts";
import { checkRepair } from "./repairs.ts";
import { randomInt } from "node:crypto";
import {
  automaticImages,
  filmSize,
  selectedImageIds,
} from "../shared/production.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import {
  measuredH3Durations,
  initialExport,
  requiresNativeMedia,
  draftFormat,
  cutTimeline,
  awaitingDecision,
  pendingPromotion,
  exportSettingsMessage,
  invalidExportField,
  type Cut,
  type CutSummary,
  type ExportSettings,
  type FilmState,
} from "../shared/film.ts";
import type { Project, ProjectSummary, Take } from "../shared/types.ts";
import { InputError } from "./http.ts";
import { prepareShots } from "./film-shot.ts";
import { proposeTimed } from "./planner.ts";
import { ReferenceUncertain } from "./reference-review.ts";
import {
  collectReference,
  guidedReference,
  type SaveReference,
} from "./reference-submission.ts";
import { freeGenerator, usedVram } from "./generator.ts";
import { projectImages } from "./assets.ts";
import { resolveRuntime } from "../shared/timing.ts";
import { promoteDraft } from "./promotion.ts";

import {
  editorialDraft,
  editorialSettings,
  nextDelivery,
} from "./editorial.ts";
import { continuationImpacts } from "./continuations.ts";
import { nativeMediaProblem } from "./media.ts";
import { assemble } from "./assemble.ts";
import { deleteExport } from "./delete-export.ts";
import { interruptReviews, pictureAdvice, soundAdvice } from "./delivery.ts";
import { activityFor } from "./render-progress.ts";
import {
  readStoryboard,
  saveStoryboard,
  StoryboardConflict,
} from "./storyboard.ts";
import { db, projects } from "./store.ts";
import {
  drain,
  withReferenceRender,
  findTake,
  saveTake,
  storeTake,
  takes as projectTakes,
} from "./takes.ts";
import { setTimeout as sleep } from "node:timers/promises";
export class FilmError extends InputError {}
type Row = Record<string, unknown>;
function fromRow(row: Row): Cut {
  return { ...JSON.parse(String(row.record)), id: Number(row.id) };
}
function read(row: Row | undefined) {
  return row && fromRow(row);
}
export function findCut(id: number) {
  return read(
    db.prepare("SELECT id,record FROM cuts WHERE id=?").get(id) as
      | Row
      | undefined,
  );
}
function latest(projectId: string, readyPass?: "draft" | "film") {
  // Cuts saved before draft rendering are finished films.
  const status = readyPass
    ? " AND status='ready' AND COALESCE(json_extract(record,'$.pass'),'film')=?"
    : "";
  return read(
    db
      .prepare(
        `SELECT id,record FROM cuts WHERE project_id=?${status} ORDER BY id DESC LIMIT 1`,
      )
      .get(projectId, ...(readyPass ? [readyPass] : [])),
  );
}
// A successful automatic edit updates the playable cut, but the last
// failed generation remains the job to monitor and retry.
function generationJob(cut: Cut | undefined) {
  if (cut?.status === "ready" && cut.failedJobId) {
    const failed = findCut(cut.failedJobId);
    if (failed?.status === "failed" && failed.projectId === cut.projectId)
      return failed;
  }
  return cut;
}
// Editorial assembly can supersede a failed job without resolving its submission.
function unresolved(projectId: string) {
  const row = db
    .prepare(`SELECT t.id,choice.key AS position,c.record,json_extract(t.record,'$.status') AS state
 FROM cuts c JOIN json_each(c.record,'$.takeIds') choice JOIN takes t ON t.id=choice.value
 WHERE c.project_id=? AND (json_extract(t.record,'$.status')='review'
 OR (c.status='cancelled' AND json_extract(t.record,'$.status') IN ('rendering','queued')))
 ORDER BY c.id DESC,choice.key LIMIT 1`)
    .get(projectId);
  if (!row) return;
  const { board }: Cut = JSON.parse(String(row.record));
  return {
    takeId: String(row.id),
    shot: Number(row.position) + 1,
    revision: board.revision,
    checking: row.state !== "review",
  };
}

function requireResolved(projectId: string) {
  const submission = unresolved(projectId);
  if (submission)
    throw new FilmError(
      `Recheck shot ${submission.shot} from revision ${submission.revision} before rendering again.`,
    );
}

export function projectSummary(project: Project): ProjectSummary {
  const board = readStoryboard(project.id);
  const image = db
    .prepare(
      "SELECT id FROM image_assets WHERE project_id=? ORDER BY rowid LIMIT 1",
    )
    .get(project.id);
  const take = db
    .prepare(
      "SELECT id FROM takes WHERE project_id=? AND json_extract(record,'$.status')='ready' ORDER BY rowid DESC LIMIT 1",
    )
    .get(project.id);
  const preview = {
    ...project,
    imageId: image && String(image.id),
    takeId: take && String(take.id),
  };
  const job = generationJob(latest(project.id));
  if (job) {
    const active = {
      preparing: job.firstCut?.stage ?? "Preparing",
      rendering: "Rendering",
      assembling: "Assembling",
      failed: "Job interrupted",
      ready: pendingPromotion(job) ? "Preparing final" : "",
      review: "",
      cancelled: "",
    }[job.status];
    const blocked = unresolved(project.id);
    if (active || blocked)
      return {
        ...preview,
        resume: "render",
        status: `Render · Revision ${board.revision} · ${
          blocked
            ? "Needs attention"
            : job.cancelRequested
              ? "Cancelling"
              : job.pauseRequested
                ? "Paused"
                : active
        }`,
      };
  }
  const current =
    job?.status === "ready" || awaitingDecision(job)
      ? job
      : job && latestPlayable(project.id)[0];
  if (current && current.board.revision >= board.revision)
    return {
      ...preview,
      takeId: current.takeIds[0],
      resume: "review",
      status: `Review & export · ${current.pass === "draft" ? "Draft" : "Final"} cut ${current.id} · Revision ${current.board.revision}`,
    };
  return board.shots.length
    ? {
        ...preview,
        resume: "storyboard",
        status: `Storyboard · Revision ${board.revision}`,
      }
    : {
        ...preview,
        resume: "setup",
        status: `Create · Revision ${board.revision}`,
      };
}

// Recompute protections on submission too. Another tab may have started a job.
function cutProtections(projectId: string) {
  const [current, retained] = latestPlayable(projectId);
  const protectedIds = new Map<number, string>();
  const job = generationJob(latest(projectId));
  for (const row of db
    .prepare(`
    SELECT id, json_extract(record,'$.approvedDraftId') AS draft,
      json_extract(record,'$.correctedFrom') AS original,
      json_extract(record,'$.repair.source') AS source
    FROM cuts WHERE project_id=? AND (status IN ('ready','preparing','rendering','assembling') OR id=?)
  `)
    .all(projectId, job?.id ?? null)) {
    for (const id of [row.draft, row.original, row.source])
      if (typeof id === "number")
        protectedIds.set(id, `Cut ${row.id} still depends on this cut.`);
  }
  if (retained)
    protectedIds.set(
      retained.id,
      retained.pass === "draft"
        ? "This is the retained draft."
        : "This is the retained final film.",
    );
  if (current) protectedIds.set(current.id, "This is the selected cut.");
  return protectedIds;
}

export async function removeCut(projectId: string, id: unknown) {
  const cut = typeof id === "number" && Number.isSafeInteger(id) && findCut(id);
  if (!cut || cut.projectId !== projectId || cut.status !== "ready")
    throw new FilmError("Choose an earlier finished cut from this project.");
  const blocker = cutProtections(projectId).get(cut.id);
  if (blocker) throw new FilmError(blocker);
  return { removed: cut.id, mediaDeleted: await deleteExport(cut) };
}

// Only requested when comparing cuts. Keep storyboards and take lists out of the response.
export function cutHistory(projectId: string): CutSummary[] {
  const protections = cutProtections(projectId);
  return db
    .prepare(
      "SELECT id, record FROM cuts WHERE project_id=? AND status='ready' ORDER BY id DESC",
    )
    .all(projectId)
    .map((row) => {
      const { id, pass, board, settings, media, delivery, status } =
        fromRow(row);
      return {
        id,
        pass,
        revision: board.revision,
        removalBlocker: protections.get(id),
        settings,
        media,
        delivery,
        status,
      };
    });
}

function latestPlayable(projectId: string) {
  const finished = latest(projectId, "film"),
    renderedDraft = latest(projectId, "draft");
  return (renderedDraft?.id ?? 0) > (finished?.id ?? 0)
    ? [renderedDraft, finished]
    : [finished, renderedDraft];
}

export function films(projectId: string): FilmState {
  const [current, retained] = latestPlayable(projectId);
  const candidates: NonNullable<FilmState["candidates"]> = Object.create(null);
  const rows = db
    .prepare(`
    SELECT DISTINCT json_extract(c.record, '$.board.shots[' || choice.key || '].id') AS shot,
      json_extract(t.record, '$.voices') AS voices,
      t.id, json_extract(t.record, '$.seed') AS seed, json_extract(t.record, '$.draftTakeId') AS draftTakeId, json_extract(t.record, '$.media') AS media, t.rowid AS sequence
    FROM cuts c JOIN json_each(c.record, '$.takeIds') choice
    JOIN takes t ON t.id=choice.value
    WHERE c.project_id=? AND json_extract(c.record,'$.pass') IS ?
      AND json_extract(t.record,'$.status')='ready'
    ORDER BY sequence`)
    .all(projectId, current?.pass ?? null);
  for (const row of rows) {
    const shot = String(row.shot);
    candidates[shot] ??= [];
    candidates[shot].push({
      id: String(row.id),
      seed: Number(row.seed),
      voices: row.voices ? JSON.parse(String(row.voices)) : undefined,
      draftTakeId: row.draftTakeId ? String(row.draftTakeId) : undefined,
      media: JSON.parse(String(row.media)),
    });
  }
  const cut = generationJob(latest(projectId));
  const progress = cut?.takeIds.map((id) => {
    const take = findTake(id);
    if (!take) return { status: "blocked" as const, error: "Take is missing" };
    const {
      status,
      error,
      lastBackendUpdate,
      renderStartedAt,
      renderFinishedAt,
    } = take;
    return {
      status,
      error,
      lastBackendUpdate,
      renderStartedAt,
      renderFinishedAt,
      voices: take.voices,
      ...activityFor(take),
    };
  });
  const draft = current && editorialDraft(current, readStoryboard(projectId));
  const impacts =
    current && draft && continuationImpacts(current, draft, new Set());
  return {
    latest: cut,
    automatic: availability(),
    unresolved: unresolved(projectId),
    progress,
    current,
    retained,
    boardEdit:
      draft && impacts?.length
        ? { revision: draft.board.revision, affected: impacts }
        : undefined,
    candidates,
  };
}
export function exportSettings(
  board: Storyboard,
  value: unknown = initialExport(board),
  direct = false,
): ExportSettings {
  const settings = board.filmPreset
    ? {
        ...filmSize(board, board.filmPreset, direct),
        fps: (value as ExportSettings)?.fps,
      }
    : (value as ExportSettings);
  const invalid = invalidExportField(settings);
  if (invalid)
    throw new FilmError(
      invalid === "fps"
        ? exportSettingsMessage
        : "Use even dimensions from 2 to 4096 pixels.",
      { field: `export-${invalid}` },
    );
  const { width, height, fps } = settings;
  return { width, height, fps };
}
export function makeFirstCut(
  project: Project,
  board: Storyboard,
  requested: unknown,
  {
    mode,
    ceiling = 6,
    review,
  }: {
    mode: "draft" | "review" | "automatic" | "direct";
    ceiling?: unknown;
    review: boolean;
  },
) {
  const { id } = project;
  const images = projectImages(id);
  board.planningImageIds = selectedImageIds(board, images);
  board.allowImageGeneration = automaticImages(board, images);
  const direct = mode === "direct";
  const automatic = mode === "automatic";
  const target = exportSettings(board, requested, direct);
  const settings = direct ? target : draftFormat(board, target);
  if (!settings || !board.filmPreset)
    throw new FilmError("Choose a film aspect ratio in Create.");
  if (automatic) validateCeiling(ceiling);
  const option = automatic
    ? automaticOption(availability(), board, settings, target)
    : undefined;
  if (option?.reason) throw new FilmError(option.reason);
  const { blocker } = resolveRuntime(board.brief);
  if (blocker) throw new FilmError(blocker);
  if (!board.brief.scenario.trim())
    throw new FilmError("Enter a scenario in Create.");
  const state = startCut(id, () => {
    const saved = readStoryboard(id);
    if (board.shots.length || saved.shots.length)
      throw new StoryboardConflict(
        "Make a first cut needs an empty storyboard. Review existing shots in Storyboard.",
      );
    return {
      projectId: id,
      // Identical retries must retain the revision used by the pending reference batch.
      board:
        JSON.stringify(saved) === JSON.stringify(board)
          ? saved
          : saveStoryboard(id, { ...board }),
      takeIds: [],
      pass: direct ? undefined : "draft",
      delivery: automatic ? undefined : { direct, review },
      firstCut: { stage: "Planning" },
      automatic: option?.id
        ? { qualification: option.id, startedAt: Date.now() }
        : undefined,
      repair: automatic
        ? { ceiling: Number(ceiling), decisions: [] }
        : undefined,
      reviewDraft: mode === "review",
      settings,
      target: direct ? undefined : target,
      status: "preparing",
    };
  });
  if (state.latest) void prepareFirstCut(project, state.latest);
  return state;
}

async function prepareFirstCut(project: Project, cut: Cut) {
  const { id } = project;
  // The browser changes control flags independently of the async worker.
  function syncControls() {
    const saved = findCut(cut.id);
    cut.pauseRequested = saved?.pauseRequested;
    cut.cancelRequested = saved?.cancelRequested;
  }
  function beforeTask() {
    syncControls();
    if (cut.pauseRequested || cut.cancelRequested)
      throw new FilmError("First cut preparation stopped.");
    if (readStoryboard(id).revision !== cut.board.revision)
      throw new StoryboardConflict(
        "The storyboard changed. Reload to view the latest saved revision.",
      );
  }
  const saveReference: SaveReference = (state) => {
    const reference = typeof state === "string" ? undefined : state;
    if (reference && !cut.firstCut?.reference) beforeTask();
    else syncControls();
    const references = cut.firstCut?.references;
    if (references && state === "ready") references.completed++;
    cut.firstCut = { stage: "Preparing references", reference, references };
    save(cut);
  };
  function onStage(
    stage: NonNullable<Cut["firstCut"]>["stage"],
    missing?: number,
  ) {
    beforeTask();
    if (stage === "Writing prompts" && cut.firstCut?.stage === stage) return;
    const completed = cut.firstCut?.references?.completed ?? 0;
    cut.firstCut = {
      stage,
      references: missing
        ? { completed, total: completed + missing }
        : undefined,
    };
    save(cut);
  }
  try {
    const reference = cut.firstCut?.reference;
    if (reference)
      await withReferenceRender(async () => {
        await collectReference(id, reference, saveReference);
        await freeGenerator("releasing Wan");
      });
    beforeTask();
    if (!cut.board.shots.length) {
      const { delivery } = cut;
      const plan = await proposeTimed(
        project,
        cut.board,
        projectImages(id),
        cut.settings.fps,
        {
          prepareReferences: true,
          referenceReview: !delivery
            ? undefined
            : !delivery.review
              ? "skip"
              : {
                  completedBatch: delivery.references?.batch,
                  record: (advice) => {
                    delivery.references = advice;
                    syncControls();
                    save(cut);
                  },
                },
          onStage,
          saveReference,
        },
      );
      beforeTask();
      db.exec("BEGIN IMMEDIATE");
      try {
        cut.board = saveStoryboard(id, { ...cut.board, ...plan });
        onStage("Checking formats");
        db.prepare("DELETE FROM reference_batches WHERE project_id=?").run(id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
    await generateFilm(
      project,
      cut.board.revision,
      cut.target ?? cut.settings,
      {
        draft: !cut.delivery?.direct,
        preparing: cut.id,
        review: cut.reviewDraft,
      },
    );
  } catch (error) {
    syncControls();
    if (cut.cancelRequested) {
      if (cut.firstCut?.reference) cut.error = String(error);
      return finishCancellation(cut);
    }
    if (error instanceof ReferenceUncertain && cut.firstCut) {
      cut.pauseRequested = true;
      cut.error = error.message;
    }
    if (cut.pauseRequested && cut.firstCut && !cut.firstCut.reference) {
      cut.firstCut.paused = true;
      save(cut);
      return;
    }
    failPreparation(cut, error);
  }
}

export function recheckReference(project: Project, cutId: unknown) {
  const cut = latest(project.id);
  if (
    !cut ||
    cut.id !== cutId ||
    !["failed", "cancelled"].includes(cut.status) ||
    !cut.firstCut?.reference
  )
    throw new FilmError("Select a reference submission that needs review.");
  if (cut.status === "cancelled") cut.cancelRequested = true;
  cut.status = "preparing";
  delete cut.error;
  delete cut.finishedAt;
  save(cut);
  void prepareFirstCut(project, cut);
  return films(project.id);
}

function failPreparation(cut: Cut, error: unknown) {
  cut.status = "failed";
  cut.finishedAt = Date.now();
  cut.error = error instanceof Error ? error.message : String(error);
  if (cut.firstCut?.reference) {
    const { subject, promptId, id } = cut.firstCut.reference;
    cut.error += ` Check ComfyUI for ${subject} · ${promptId ? `job ${promptId}` : `filmMaker/${id}-reference`}. Recheck the original reference before rendering again.`;
  } else if (readStoryboard(cut.projectId).revision !== cut.board.revision)
    cut.error =
      "The storyboard changed. Reload to view the latest saved revision.";
  else if (!cut.board.shots.length)
    cut.error +=
      " Return to Create and choose Plan timed beats to review a new proposal using saved references.";
  save(cut);
}

export async function generateFilm(
  project: Project,
  revision: unknown,
  requested: unknown,
  action?:
    | { cutId: unknown }
    | { draft: boolean; preparing?: number; review?: boolean }
    | { correct: unknown; preview: boolean; seed: unknown },
): Promise<FilmState> {
  const saved = readStoryboard(project.id);
  if (saved.revision !== revision)
    throw new StoryboardConflict(
      "The saved storyboard changed. Review the latest revision before generating.",
    );
  if (!saved.shots.length)
    throw new FilmError(
      "Save the current storyboard before generating a film.",
    );
  requireResolved(project.id);
  const newest = latest(project.id);
  const previous = generationJob(newest);
  const retry = action && "cutId" in action ? action : undefined;
  const edit = action && "correct" in action ? action : undefined;
  const current = edit && films(project.id).current;
  if (edit && (!current || current.id !== edit.correct))
    throw new FilmError("The current cut changed. Preview corrections again.");
  if (retry && (previous?.status !== "failed" || previous.id !== retry.cutId))
    throw new FilmError("This failed film has already been replaced.");
  if (retry && previous?.repair)
    throw new FilmError(
      "Review the original cut and choose a manual correction.",
    );
  if (retry && previous?.approvedDraftId)
    return promoteDraft(
      project,
      previous.approvedDraftId,
      revision,
      previous.id,
      previous,
    );
  // A failed voice job can include marked takes from different Cast revisions.
  // Retry that selection, even if a recording has since been removed.
  const replay = !!(
    retry && previous?.takeIds.some((id) => findTake(id)?.voices?.length)
  );
  const board = replay && previous ? previous.board : saved;
  const base = current ?? (retry && previous);
  const format = current
    ? (current.target ?? current.settings)
    : replay
      ? (previous?.target ?? previous?.settings)
      : (requested ?? previous?.target ?? previous?.settings);
  const preparing =
    action &&
    "draft" in action &&
    action.preparing === newest?.id &&
    action.preparing !== undefined
      ? newest
      : undefined;
  const guided = preparing ?? (retry ? previous : undefined);
  const delivery = guided?.delivery;
  const target = guided?.delivery?.direct
    ? guided.settings
    : exportSettings(board, format);
  const draft = base
    ? base.pass === "draft"
    : action && "draft" in action && action.draft;
  const reviewDraft =
    base?.reviewDraft ?? (action && "draft" in action && action.review);
  const settings = draft ? draftFormat(board, target) : target;
  if (preparing?.automatic) {
    const option = automaticOption(availability(), board, settings, target);
    if (option.id !== preparing.automatic.qualification)
      throw new FilmError(
        option.reason ??
          "Automatic qualification changed. Choose Draft for approval.",
      );
  }
  if (!settings)
    throw new FilmError(
      "Choose and save a film aspect ratio before rendering a draft.",
    );
  if (delivery?.direct) {
    if (retry && previous?.board.revision !== board.revision)
      throw new FilmError(
        "The direct final plan changed. Check the saved storyboard and choose Render final now.",
      );
    const frames = cutTimeline({ board, settings }).at(-1)?.endFrame ?? 0;
    if (
      !board.fullTakes &&
      Math.abs(frames - Math.round(board.brief.runtime * settings.fps)) > 1
    )
      throw new FilmError(
        "The direct final plan no longer matches the requested duration.",
      );
  }
  const sourceCut =
    retry &&
    base &&
    (base.board.revision !== board.revision ||
      settings.fps !== base.settings.fps)
      ? { ...base, trims: undefined, sourceOffsets: undefined }
      : base;
  const { takes: prepared, impacts } = await prepareShots(
    project,
    board,
    settings,
    undefined,
    sourceCut,
    draft || delivery?.direct ? target : undefined,
    replay,
  );
  if (edit?.preview && current)
    return {
      correction: {
        cutId: current.id,
        revision: board.revision,
        settings,
        changes: impacts,
      },
    };
  if (edit) {
    if (edit.seed !== "same" && edit.seed !== "fresh")
      throw new FilmError("Choose same or fresh seeds for corrections.");
    for (const [i, take] of prepared.entries()) {
      if (take.status === "ready") continue;
      if (board.shots[i].locked)
        throw new FilmError(
          `Shot ${i + 1} is locked. Unlock it before correcting the cut.`,
        );
      if (edit.seed === "fresh")
        take.seed = (take.seed + randomInt(1, 2 ** 32)) % 2 ** 32;
    }
  }
  return startCut(
    project.id,
    () => {
      if (saved.revision !== readStoryboard(project.id).revision)
        throw new StoryboardConflict(
          "The saved storyboard changed during preflight.",
        );
      if (
        latest(project.id)?.id !== newest?.id ||
        (current && films(project.id).current?.id !== current.id)
      )
        throw new FilmError(
          "The storyboard or latest cut changed during preflight. Try again.",
        );

      for (const take of prepared) if (take.status !== "ready") storeTake(take);
      const takeIds = prepared.map((t) => t.id);

      return {
        projectId: project.id,
        board,
        takeIds,
        settings,
        pass: draft ? "draft" : undefined,
        delivery,
        automatic: preparing?.automatic,
        repair: preparing?.repair,
        reviewDraft,
        target: draft ? target : undefined,
        ...editorialSettings(sourceCut),
        compareFirst: sourceCut?.compareFirst,
        correctedFrom: current?.id ?? sourceCut?.correctedFrom,
        previousFilmId:
          !draft && !edit ? latest(project.id, "film")?.id : undefined,
        status: "rendering",
      };
    },
    action && "draft" in action ? action.preparing : undefined,
  );
}
function validateCeiling(ceiling: unknown): asserts ceiling is number {
  if (
    typeof ceiling !== "number" ||
    !Number.isSafeInteger(ceiling) ||
    ceiling < 0
  )
    throw new FilmError("Choose a nonnegative whole render limit.");
}
export function startRepair(
  projectId: string,
  cutId: unknown,
  ceiling: unknown = 6,
) {
  const { current, latest } = films(projectId);
  requireResolved(projectId);
  if (
    !current ||
    current.id !== cutId ||
    latest?.status === "failed" ||
    latest?.repair ||
    current.board.revision !== readStoryboard(projectId).revision
  )
    throw new FilmError("Review the latest saved cut before repairing again.");
  validateCeiling(ceiling);
  return startCut(projectId, () => ({
    ...current,
    delivery: undefined,
    media: undefined,
    finishedAt: undefined,
    status: "assembling",
    repair: { source: current.id, ceiling, decisions: [] },
  }));
}

export function undoIntervalRepair(projectId: string, cutId: unknown) {
  const { current, latest } = films(projectId);
  const original = current?.correctedFrom && findCut(current.correctedFrom);
  if (
    !current ||
    !original ||
    current.id !== cutId ||
    latest?.id !== cutId ||
    !current.repair?.passed ||
    current.repair.intervals?.first.cutId !== original.id ||
    original.projectId !== projectId ||
    original.status !== "ready" ||
    original.board.revision !== readStoryboard(projectId).revision
  )
    throw new FilmError("Review the latest interval repair before undoing.");
  requireResolved(projectId);
  return startCut(projectId, () => ({
    ...original,
    media: undefined,
    finishedAt: undefined,
    status: "assembling",
  }));
}

export function acceptReview(
  projectId: string,
  cutId: unknown,
  revision: unknown,
) {
  const cut = latest(projectId);
  if (
    !cut?.automatic ||
    cut.id !== cutId ||
    !awaitingDecision(cut) ||
    cut.board.revision !== revision ||
    readStoryboard(projectId).revision !== revision
  )
    throw new FilmError(
      "The cut or storyboard changed. Review the latest version.",
    );
  requireResolved(projectId);
  db.exec("BEGIN IMMEDIATE");
  try {
    if (cut.repair?.correctedPrompt)
      cut.board = saveStoryboard(projectId, { ...cut.board });
    cut.automatic.acceptedAt = Date.now();
    cut.status = "ready";
    save(cut);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return films(projectId);
}
export function requireAvailableReferences(projectId: string) {
  if (guidedReference(projectId))
    throw new FilmError(
      "Recheck the original image in Create with Create missing references with Wan and Plan timed beats.",
    );
  const pending = latest(projectId);
  if (pending?.status === "preparing")
    throw new FilmError(
      "Wait for the current first cut or cancel preparation in Render.",
    );
  if (pending?.firstCut?.reference)
    throw new FilmError(
      "Recheck the original reference before rendering again.",
    );
  return pending;
}

export function startCut(
  projectId: string,
  build: () => Omit<Cut, "id">,
  preparing?: number,
): FilmState {
  const pending =
    preparing === undefined
      ? requireAvailableReferences(projectId)
      : latest(projectId);
  if (
    preparing !== undefined &&
    (pending?.pauseRequested || pending?.cancelRequested)
  )
    throw new FilmError("First cut preparation stopped.");
  if (
    preparing !== undefined &&
    (pending?.id !== preparing || pending.status !== "preparing")
  )
    throw new FilmError("The first cut has been replaced.");
  if (
    preparing === undefined &&
    pending &&
    ["rendering", "assembling"].includes(pending.status)
  )
    throw new FilmError("A film is already running for this project.");
  db.exec("BEGIN IMMEDIATE");
  try {
    const next = build();
    if (next.observedMotion)
      checkTiming(next.board, next.settings.fps, { ...next, id: 0 });
    if (next.status === "rendering" || next.status === "preparing")
      requireResolved(projectId);
    if (preparing !== undefined)
      save({
        ...next,
        id: preparing,
        startedAt: pending?.startedAt,
        firstCut: { stage: "Queued" },
      });
    else insertCut(next);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  const state = films(projectId);
  // Planning may need the shared worker immediately for a resumed reference batch.
  if (state.latest?.status !== "preparing") {
    drain();
    drainFilms();
  }
  return state;
}
function insertCut(cut: Omit<Cut, "id">) {
  const record = { ...cut, id: undefined, startedAt: Date.now() };
  db.prepare(`INSERT INTO cuts(id,project_id,status,record)
    SELECT MAX(COALESCE((SELECT MAX(id) FROM cuts),0),
               COALESCE((SELECT MAX(last_cut) FROM deleted_projects),0))+1, ?, ?, ?`).run(
    cut.projectId,
    cut.status,
    JSON.stringify(record),
  );
}
function save(cut: Cut) {
  db.prepare("UPDATE cuts SET status=?,record=? WHERE id=?").run(
    cut.status,
    JSON.stringify(cut),
    cut.id,
  );
}
function finishCancellation(cut: Cut) {
  cut.status = "cancelled";
  cut.finishedAt = Date.now();
  // Don't replay edits saved during the abandoned run on startup.
  cut.cancelledAtRevision = readStoryboard(cut.projectId).revision;
  delete cut.cancelRequested;
  save(cut);
}

export function cancelFilm(projectId: string, cutId: unknown) {
  const cut = latest(projectId);
  if (
    cut?.automatic &&
    cut.id === cutId &&
    cut.repair &&
    pendingPromotion(cut)
  ) {
    cut.automatic.cancelledAt = Date.now();
    cut.repair.attention =
      "Automatic final cancelled. Review your draft to render manually.";
    save(cut);
    return films(projectId);
  }
  if (
    cut &&
    cut.id === cutId &&
    (cut.status === "cancelled" ||
      cut.cancelRequested ||
      cut.automatic?.cancelledAt)
  )
    return films(projectId);
  if (cut && cut.id === cutId && cut.status === "preparing") {
    delete cut.pauseRequested;
    if (cut.firstCut?.paused) {
      delete cut.firstCut.paused;
      finishCancellation(cut);
    } else {
      cut.cancelRequested = true;
      save(cut);
    }
    return films(projectId);
  }
  if (!cut || cut.id !== cutId || cut.status !== "rendering")
    throw new FilmError("This film is no longer rendering.");
  db.exec("BEGIN IMMEDIATE");
  try {
    // The take worker resumes independently at startup, including continuations.
    let active = false;
    for (const id of cut.takeIds) {
      const take = findTake(id);
      if (take?.status === "rendering") active = true;
      if (take?.status !== "queued" && take?.status !== "waiting") continue;
      // A queued recheck already crossed the submission boundary.
      take.status = take.submission?.sentAt ? "review" : "cancelled";
      saveTake(take);
    }
    delete cut.pauseRequested;
    if (active) {
      cut.cancelRequested = true;
      save(cut);
    } else finishCancellation(cut);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return films(projectId);
}

export function pauseFilm(project: Project, cutId: unknown, paused: boolean) {
  const projectId = project.id;
  const cut = latest(projectId);
  if (
    cut &&
    cut.id === cutId &&
    cut.status === "preparing" &&
    cut.firstCut &&
    !cut.cancelRequested
  ) {
    if (!paused && !cut.firstCut.paused)
      throw new FilmError("Wait for the active task to finish.");
    cut.pauseRequested = paused;
    if (!paused) {
      delete cut.firstCut.paused;
      delete cut.error;
    }
    save(cut);
    if (!paused) void prepareFirstCut(project, cut);
    return films(projectId);
  }
  if (
    !cut ||
    cut.id !== cutId ||
    cut.status !== "rendering" ||
    cut.cancelRequested
  )
    throw new FilmError("This film is no longer rendering.");
  cut.pauseRequested = paused;
  save(cut);
  if (!paused) drain();
  return films(projectId);
}
export function recheckSubmission(projectId: string, takeId: unknown) {
  const take = typeof takeId === "string" && findTake(takeId);
  if (
    !take ||
    take.projectId !== projectId ||
    take.status !== "review" ||
    !take.submission?.sentAt
  )
    throw new FilmError("Select a submission that needs review.");
  db.exec("BEGIN IMMEDIATE");
  try {
    take.status = "queued";
    delete take.error;
    saveTake(take);
    const newest = latest(projectId);
    const cut = read(
      db
        .prepare(
          "SELECT c.id,c.record FROM cuts c WHERE project_id=? AND EXISTS (SELECT 1 FROM json_each(c.record,'$.takeIds') WHERE value=?) ORDER BY c.id DESC LIMIT 1",
        )
        .get(projectId, take.id),
    );
    if (cut?.cancelRequested)
      throw new FilmError("Wait for cancellation to finish before rechecking.");
    // Continuations always reference an earlier take. Restore descendants in
    // creation order so multi-shot chains wait on their original sources.
    const recovering = new Set([take.id]);
    for (const dependent of projectTakes(projectId).reverse()) {
      if (
        cut?.status === "cancelled" ||
        !cut?.takeIds.includes(dependent.id) ||
        dependent.status !== "blocked" ||
        !dependent.continuation ||
        !recovering.has(dependent.continuation.takeId)
      )
        continue;
      dependent.status = "waiting";
      delete dependent.error;
      saveTake(dependent);
      recovering.add(dependent.id);
    }
    if (cut?.status === "failed") {
      if (
        newest?.status === "preparing" ||
        newest?.status === "assembling" ||
        newest?.status === "rendering"
      )
        throw new FilmError(
          "Wait for the active film to finish, then recheck this submission.",
        );
      cut.status = "rendering";
      delete cut.error;
      delete cut.finishedAt;
      if (newest?.id === cut.id) save(cut);
      else insertCut(cut);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  drain();
  void drainFilms();
  return take;
}

export function assembleBoardEdit(
  projectId: string,
  board = readStoryboard(projectId),
) {
  const { current, latest } = films(projectId);
  if (
    !current ||
    (latest?.status === "cancelled" &&
      (latest.cancelledAtRevision ?? latest.board.revision) >=
        board.revision) ||
    (latest?.status === "failed" && latest.board.revision >= board.revision) ||
    latest?.firstCut?.reference ||
    latest?.status === "preparing" ||
    latest?.status === "assembling" ||
    latest?.status === "rendering"
  )
    return;
  const draft = editorialDraft(current, board);
  if (!draft || continuationImpacts(current, draft, new Set()).length) return;
  startCut(projectId, () => ({
    projectId,
    board,
    settings: current.settings,
    pass: current.pass,
    reviewDraft: current.reviewDraft,
    delivery: nextDelivery(current),
    target: current.target,
    takeIds: draft.takeIds,
    failedJobId: latest?.status === "failed" ? latest.id : undefined,
    correctedFrom: current.correctedFrom,
    ...editorialSettings(current),
    status: "assembling",
  }));
}

async function promoteAutomatic(cut: Cut) {
  if (!cut.repair) return;
  try {
    const project = projects().find((p) => p.id === cut.projectId);
    if (project)
      await promoteDraft(
        project,
        cut.id,
        cut.board.revision,
        cut.id,
        undefined,
        true,
      );
  } catch (error) {
    const pending = latest(cut.projectId);
    if (pending?.id !== cut.id || !pendingPromotion(pending)) return;
    cut.repair.attention = (error as Error).message;
    save(cut);
  }
}

let lastSample: { cutId: number; time: number } | undefined;
function sampleVram(cut: Cut) {
  const time = Date.now();
  if (lastSample?.cutId === cut.id && time - lastSample.time < 1000) return;
  lastSample = { cutId: cut.id, time };
  void usedVram().then((bytes) => {
    if (bytes === undefined) return;
    const current = findCut(cut.id);
    if (current?.status !== "rendering") return;
    const pass = current.automatic ?? current;
    if ((pass.peakVram ?? -1) < bytes) {
      pass.peakVram = bytes;
      save(current);
    }
  });
}
async function complete(cut: Cut) {
  try {
    const selected = cut.takeIds.map(findTake);
    if (
      requiresNativeMedia(cut) &&
      selected.some((take) => take?.status === "rendering")
    )
      sampleVram(cut);
    if (
      selected.some(
        (take) =>
          take && ["queued", "rendering", "waiting"].includes(take.status),
      )
    )
      return;
    if (cut.cancelRequested) return finishCancellation(cut);
    const takes: Take[] = [];
    for (const [index, take] of selected.entries()) {
      if (!take || ["failed", "blocked", "review"].includes(take.status))
        throw Error(`Shot ${index + 1}: ${take?.error ?? "Take is missing"}`);
      if (take.status !== "ready") return;
      takes.push(take);
    }
    if (cut.automatic) {
      const draft = cut.pass
        ? cut
        : cut.approvedDraftId
          ? findCut(cut.approvedDraftId)
          : undefined;
      if (!draft?.target) throw new FilmError("Review the missing draft.");
      const option = automaticOption(
        availability(),
        cut.board,
        draft.settings,
        draft.target,
      );
      if (!option.id || option.id !== cut.automatic.qualification)
        throw new FilmError(
          option.reason ??
            "Automatic qualification changed. Review the footage manually.",
        );
    }
    if (requiresNativeMedia(cut)) {
      for (const [i, take] of takes.entries()) {
        const issue = nativeMediaProblem(take, cut.settings);
        if (issue) throw new FilmError(`Shot ${i + 1}: ${issue}`);
      }
    }
    if (cut.board.fullTakes) {
      cut.h3Durations = measuredH3Durations(takes);
      checkTiming(cut.board, cut.settings.fps, cut);
    }
    if (cut.compareFirst) {
      cut.finishedAt = Date.now();
      cut.status = "review";
      save(cut);
      assembleBoardEdit(cut.projectId);
      return;
    }
    cut.status = "assembling";
    save(cut);
    const source = cut.repair?.source;
    if (!source) {
      const task = beginTask("Assembling film");
      try {
        cut.media = await assemble(cut, takes);
      } finally {
        task.stop();
      }
    }
    if (cut.repair) {
      const next = await checkRepair(cut, source ? findCut(source) : cut);
      if (
        latest(cut.projectId)?.id !== cut.id ||
        readStoryboard(cut.projectId).revision !== cut.board.revision
      ) {
        cut.repair.attention =
          "The saved storyboard changed. Review the latest revision.";
        delete cut.repair.passed;
      }
      cut.status = cut.repair.passed && !source ? "ready" : "review";
      cut.finishedAt = Date.now();
      db.exec("BEGIN IMMEDIATE");
      try {
        if (cut.status === "ready" && cut.repair.correctedPrompt)
          cut.board = saveStoryboard(cut.projectId, { ...cut.board });
        save(cut);
        if (next && !cut.repair.attention) {
          for (const take of next.jobs) storeTake(take);
          insertCut(next.candidate);
        }
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      if (next?.jobs.length) drain();
      if (pendingPromotion(cut)) void promoteAutomatic(cut);
      return;
    }
    cut.status = "ready";
  } catch (e) {
    cut.status = "failed";
    cut.error = e instanceof Error ? e.message : String(e);
    if (cut.repair) {
      delete cut.repair.passed;
      cut.repair.attention = cut.error;
    }
  }
  cut.finishedAt = Date.now();
  save(cut);
  if (cut.status === "ready" && cut.delivery?.review)
    void Promise.allSettled([pictureAdvice(cut), soundAdvice(cut)]);
  assembleBoardEdit(cut.projectId);
}
let working = false;
async function drainFilms() {
  if (working) return;
  working = true;
  try {
    while (true) {
      const pending = db
        .prepare(
          "SELECT id FROM cuts WHERE status IN ('rendering','assembling') ORDER BY id",
        )
        .all();
      if (!pending.length) return;
      for (const row of pending) {
        // Another film's assembly may have yielded while this one was cancelled.
        const cut = findCut(Number(row.id));
        if (cut && (cut.status === "rendering" || cut.status === "assembling"))
          await complete(cut);
      }
      await sleep(250);
    }
  } finally {
    working = false;
  }
}
// The saved storyboard is the durable editorial intent. Reconcile a crash
// between finalizing the frozen cut and scheduling the edited assembly.
interruptReviews();
for (const project of projects()) {
  const pending = latest(project.id);
  if (pending?.status === "preparing") {
    // Legacy studios saved this stage without tracking the submitted image.
    // Replaying it could pay for a second copy of an accepted request.
    const preparation = pending.firstCut;
    if (
      preparation?.stage === "Preparing references" &&
      !preparation.reference &&
      !preparation.references
    )
      failPreparation(
        pending,
        "Reference preparation was interrupted. Check ComfyUI for unfinished work before retrying.",
      );
    else if (!preparation?.paused)
      setImmediate(() => void prepareFirstCut(project, pending));
  } else if (pending && pendingPromotion(pending)) {
    // The draft approval and final queue are separate durable transactions.
    // Only the latest checked draft can still be awaiting final preflight.
    setImmediate(() => void promoteAutomatic(pending));
  } else assembleBoardEdit(project.id);
}
void drainFilms();
