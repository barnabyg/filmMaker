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
import { drain, findTake } from "./takes.ts";
import { setTimeout as sleep } from "node:timers/promises";
export class FilmError extends Error {}
db.exec(
  "CREATE TABLE IF NOT EXISTS cuts(id INTEGER PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), status TEXT NOT NULL, record TEXT NOT NULL)",
);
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
  return { latest: latest(projectId), current: latest(projectId, true) };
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
  if (previous && ["rendering", "assembling"].includes(previous.status))
    throw new FilmError("A film is already running for this project.");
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
  db.exec("BEGIN IMMEDIATE");
  try {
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
    const record: Omit<Cut, "id"> = {
      projectId: project.id,
      board,
      takeIds,
      settings,
      status: "rendering",
    };
    db.prepare("INSERT INTO cuts(project_id,status,record) VALUES(?,?,?)").run(
      project.id,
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
  return films(project.id);
}
function save(cut: Cut) {
  db.prepare("UPDATE cuts SET status=?,record=? WHERE id=?").run(
    cut.status,
    JSON.stringify(cut),
    cut.id,
  );
}
async function complete(cut: Cut) {
  try {
    const takes: Take[] = [];
    for (const [index, id] of cut.takeIds.entries()) {
      const take = findTake(id);
      if (!take || take.status === "failed" || take.status === "blocked")
        throw Error(`Shot ${index + 1}: ${take?.error ?? "Take is missing"}`);
      if (take.status !== "ready") return;
      takes.push(take);
    }
    cut.status = "assembling";
    save(cut);
    cut.media = await assemble(cut, takes);
    cut.status = "ready";
  } catch (e) {
    cut.status = "failed";
    cut.error = e instanceof Error ? e.message : String(e);
  }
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
