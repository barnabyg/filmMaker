import { randomInt } from "node:crypto";
import {
  defaultExport,
  type Cut,
  type ExportSettings,
  type FilmState,
} from "../shared/film.ts";
import type { Project, Take } from "../shared/types.ts";
import { enqueueShot } from "./film-shot.ts";
import { assemble } from "./assemble.ts";
import { readStoryboard } from "./storyboard.ts";
import { db } from "./store.ts";
import { drain, findTake, saveTake, takes as projectTakes } from "./takes.ts";
import { setTimeout as sleep } from "node:timers/promises";
export class FilmError extends Error {}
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
function latest(projectId: string, ready = false) {
  const status = ready ? " AND status='ready'" : "";
  return read(
    db
      .prepare(
        `SELECT id,record FROM cuts WHERE project_id=?${status} ORDER BY id DESC LIMIT 1`,
      )
      .get(projectId),
  );
}
export function films(projectId: string): FilmState {
  const candidates: NonNullable<FilmState["candidates"]> = Object.create(null);
  const rows = db
    .prepare(`
    SELECT DISTINCT json_extract(c.record, '$.board.shots[' || choice.key || '].id') AS shot,
      t.id, json_extract(t.record, '$.seed') AS seed, t.rowid AS sequence
    FROM cuts c JOIN json_each(c.record, '$.takeIds') choice
    JOIN takes t ON t.id=choice.value
    WHERE c.project_id=? AND json_extract(t.record,'$.status')='ready'
    ORDER BY sequence`)
    .all(projectId);
  for (const row of rows) {
    const shot = String(row.shot);
    candidates[shot] ??= [];
    candidates[shot].push({
      id: String(row.id),
      seed: Number(row.seed),
    });
  }
  const cut = latest(projectId);
  const progress = cut?.takeIds.map((id) => {
    const take = findTake(id);
    if (!take) return { status: "blocked" as const, error: "Take is missing" };
    const { status, error, lastBackendUpdate } = take;
    return { status, error, lastBackendUpdate };
  });
  return {
    latest: cut,
    progress,
    current: latest(projectId, true),
    candidates,
  };
}
function exportSettings(value: unknown): ExportSettings {
  const s = value as Partial<ExportSettings> | null;
  const settings = { ...defaultExport };
  for (const key of ["width", "height", "fps"] as const) {
    const n = s?.[key];
    if (
      typeof n !== "number" ||
      !Number.isInteger(n) ||
      (key === "fps" ? n < 1 || n > 120 : n < 2 || n > 4096 || n % 2 !== 0)
    )
      throw new FilmError(
        "Use even export dimensions from 2–4096 pixels and a frame rate from 1–120 fps.",
      );
    settings[key] = n;
  }
  return settings;
}
export function generateFilm(
  project: Project,
  revision: unknown,
  requested: unknown,
): FilmState {
  const board = readStoryboard(project.id);
  if (!board.shots.length || board.revision !== revision)
    throw new FilmError(
      "Save the current storyboard before generating a film.",
    );
  const previous = latest(project.id);
  const settings = exportSettings(
    requested ?? previous?.settings ?? defaultExport,
  );
  let duration = 0;
  for (const [i, shot] of board.shots.entries()) {
    const start = Math.round(duration * settings.fps);
    duration += shot.duration;
    if (Math.round(duration * settings.fps) <= start)
      throw new FilmError(
        `Shot ${i + 1}: duration is less than one export frame.`,
      );
  }
  return startCut(project.id, () => {
    const sources = new Map<
      string,
      { take: Take; shot: (typeof board.shots)[number] }
    >();
    const takeIds = board.shots.map((shot, i) => {
      try {
        const take = enqueueShot(
          project,
          shot,
          randomInt(2 ** 32),
          shot.continuation && sources.get(shot.continuation.shotId),
        );
        sources.set(shot.id, { shot, take });
        return take.id;
      } catch (e) {
        throw new FilmError(`Shot ${i + 1}: ${(e as Error).message}`);
      }
    });
    return {
      projectId: project.id,
      board,
      takeIds,
      settings,
      status: "rendering",
    };
  });
}
export function startCut(
  projectId: string,
  build: () => Omit<Cut, "id">,
): FilmState {
  const pending = latest(projectId);
  if (pending && ["rendering", "assembling"].includes(pending.status))
    throw new FilmError("A film is already running for this project.");
  db.exec("BEGIN IMMEDIATE");
  try {
    const record = { ...build(), startedAt: Date.now() };
    db.prepare("INSERT INTO cuts(project_id,status,record) VALUES(?,?,?)").run(
      projectId,
      record.status,
      JSON.stringify(record),
    );
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  drain();
  drainFilms();
  return films(projectId);
}
function save(cut: Cut) {
  db.prepare("UPDATE cuts SET status=?,record=? WHERE id=?").run(
    cut.status,
    JSON.stringify(cut),
    cut.id,
  );
}
export function pauseFilm(projectId: string, cutId: unknown, paused: boolean) {
  const cut = latest(projectId);
  if (!cut || cut.id !== cutId || cut.status !== "rendering")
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
    // Continuations always reference an earlier take. Restore descendants in
    // creation order so multi-shot chains wait on their original sources.
    const recovering = new Set([take.id]);
    for (const dependent of projectTakes(projectId).reverse()) {
      if (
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
    const cut = latest(projectId);
    if (
      cut?.status === "failed" &&
      cut.takeIds.some((id) => recovering.has(id))
    ) {
      cut.status = "rendering";
      delete cut.error;
      delete cut.finishedAt;
      save(cut);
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

async function complete(cut: Cut) {
  try {
    const selected = cut.takeIds.map(findTake);
    if (
      selected.some(
        (take) =>
          take && ["queued", "rendering", "waiting"].includes(take.status),
      )
    )
      return;
    const takes: Take[] = [];
    for (const [index, take] of selected.entries()) {
      if (!take || ["failed", "blocked", "review"].includes(take.status))
        throw Error(`Shot ${index + 1}: ${take?.error ?? "Take is missing"}`);
      if (take.status !== "ready") return;
      takes.push(take);
    }
    if (cut.compareFirst) {
      cut.finishedAt = Date.now();
      cut.status = "review";
      save(cut);
      return;
    }
    cut.status = "assembling";
    save(cut);
    cut.media = await assemble(cut, takes);
    cut.status = "ready";
  } catch (e) {
    cut.status = "failed";
    cut.error = e instanceof Error ? e.message : String(e);
  }
  cut.finishedAt = Date.now();
  save(cut);
}
let working = false;
async function drainFilms() {
  if (working) return;
  working = true;
  try {
    while (true) {
      const pending = db
        .prepare(
          "SELECT id,record FROM cuts WHERE status IN ('rendering','assembling') ORDER BY id",
        )
        .all();
      if (!pending.length) return;
      for (const row of pending) await complete(fromRow(row));
      await sleep(250);
    }
  } finally {
    working = false;
  }
}
void drainFilms();
