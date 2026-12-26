import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import type { Cut, FilmState } from "../shared/film.ts";
import { startStudio } from "../tests/studio.ts";
import type { Take } from "../shared/types.ts";
import { sample } from "./h3-pairs.ts";
import { prepareLocalLibrary } from "./local-studio.ts";
import type { PlannerConfiguration } from "../shared/configuration.ts";
import {
  firstCut,
  h3Submission,
  get,
  waitForFilm,
  withBrowser,
  exportCut,
  submitFilm,
} from "./first-cut.ts";

const scenario =
  "A 20-second film. A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.";
const save = (dir: string, file: string, data: object) =>
  writeFile(path.join(dir, file), JSON.stringify(data, null, 2));

interface Draft {
  cut: Cut;
  sha256: string;
  takes: Take[];
  status: string;
}

const criteria = {
  recognisableCaptain: "",
  spotsSailAtWheel: "",
  extendsBeforeLooking: "",
  secondShipReveal: "",
  sound: "",
};

type Environment = {
  backend: string;
  planner?: string;
  filmTimeoutMs?: number;
};

export async function pirateDraft(dir: string, environment: Environment) {
  await mkdir(dir);
  if (!environment.planner)
    await prepareLocalLibrary(path.join(dir, "library"));
  return run(dir, environment);
}

export async function pirateFinal(dir: string, environment: Environment) {
  const load = async (file: string) =>
    JSON.parse(await readFile(path.join(dir, file), "utf8"));
  const draft: Draft = await load("draft.json");
  const review = await load("draft-review.json");
  if (
    draft.status !== "awaiting review" ||
    review.approveFinal !== true ||
    review.watchedWithSound !== true ||
    review.cutId !== draft.cut.id ||
    review.sha256 !== draft.sha256 ||
    Object.keys(criteria).some((k) => review[k] !== "pass") ||
    !Number.isFinite(review.reviewSeconds) ||
    review.reviewSeconds <= 0 ||
    typeof review.observations !== "string" ||
    !review.observations.trim() ||
    createHash("sha256")
      .update(await readFile(path.join(dir, "draft.mp4")))
      .digest("hex") !== draft.sha256
  )
    throw Error(
      "Explicit approval requires a complete passing review of this draft with sound.",
    );
  await access(path.join(dir, "library", "library.sqlite"));
  if (existsSync(path.join(dir, "final-review.json")))
    throw Error("Final already exported. Check saved evidence.");
  return run(dir, environment, { ...draft, review });
}

async function reviewPage(page: Page, url: string, projectId: string) {
  await page.goto(`${url}?project=${projectId}`);
  await page.getByRole("button", { name: "Review & export" }).click();
}

type Approved = Draft & { review: object };

async function promote(
  url: string,
  dir: string,
  draft: Approved,
  timeoutMs?: number,
) {
  const { cut } = draft;
  const project = `${url}/api/projects/${cut.projectId}`;
  const state = await get<FilmState>(`${project}/films`);
  // The studio holds the library lock. Only a committed cut can queue work.
  const saved =
    state.latest?.approvedDraftId === cut.id ? state.latest : undefined;
  const file = path.join(dir, "approval.json");
  const approved = existsSync(file);
  if (approved || saved) {
    const { approvedAt, ...review } = JSON.parse(await readFile(file, "utf8"));
    expect(approvedAt).toBeGreaterThan(0);
    expect(review).toEqual(draft.review);
  }
  if (!saved) expect(state.latest).toEqual(cut);
  expect(saved?.status === "ready" ? state.retained : state.current).toEqual(
    cut,
  );
  const all = await get<Take[]>(`${project}/takes`);
  expect(all.filter((t) => !saved?.takeIds.includes(t.id))).toEqual(
    draft.takes,
  );
  return withBrowser(async (page) => {
    await reviewPage(page, url, cut.projectId);
    const media = await page.request.get(`${url}/api/films/${cut.id}/media`, {
      failOnStatusCode: true,
    });
    expect(
      createHash("sha256")
        .update(await media.body())
        .digest("hex"),
    ).toBe(draft.sha256);
    if (saved) return saved;
    await expect(page.getByLabel("Draft approval")).toContainText(
      `Approve cut ${cut.id}`,
    );
    if (!approved)
      await writeFile(
        file,
        JSON.stringify({ ...draft.review, approvedAt: Date.now() }, null, 2),
        { flag: "wx" },
      );
    return submitFilm(page, "Render final", timeoutMs);
  });
}

async function run(dir: string, environment: Environment, draft?: Approved) {
  const { backend, planner } = environment;
  const pass = draft ? "final" : "draft";
  const [width, height] = draft ? [1024, 576] : [512, 288];
  const app = await startStudio(path.join(dir, "library"), backend, {
    FILMMAKER_PLANNER_BASE_URL: planner,
    FILMMAKER_PLANNER_API_KEY: undefined,
    OPENAI_API_KEY: undefined,
  });
  const stop = new AbortController();
  const stats = {
    startedAt: Date.now(),
    samples: 0,
    interventions: draft ? 1 : 0,
  };
  const sampling = sample(backend, stats, stop.signal);
  let cut: Cut | undefined;
  let takes: Take[] = [];
  let measured = false;
  let projectUrl: string | undefined;
  async function snapshot(latest: Cut) {
    cut = latest;
    const all = await get<Take[]>(`${projectUrl}/takes`);
    takes = all.filter((t) => !draft?.cut.takeIds.includes(t.id));
    measured = true;
  }
  const report = () => ({
    ...stats,
    elapsedMs: Date.now() - stats.startedAt,
    scenario,
    environment,
    cut,
    takes,
    costIncomplete:
      !measured ||
      takes.some(
        (t) =>
          t.submission?.sentAt &&
          (!t.submission.promptId || !t.media?.frames || !t.media.fps),
      ),
    videoRenders: measured
      ? takes.filter((t) => t.submission?.promptId).length
      : null,
    generatedSeconds: measured
      ? takes.reduce(
          (sum, t) =>
            sum +
            (t.media?.frames && t.media.fps ? t.media.frames / t.media.fps : 0),
          0,
        )
      : null,
    deliveredSeconds: 0,
  });
  try {
    if (!planner) {
      const config = await get<PlannerConfiguration>(
        `${app.url}/api/configuration/planner`,
      );
      if (
        config.provider !== "local" ||
        !config.managedQwen ||
        config.localModel ||
        config.qwenState !== "unloaded"
      )
        throw Error(
          "Use local managed Qwen4 and leave its port free before starting.",
        );
    }
    const job = draft
      ? await promote(app.url, dir, draft, environment.filmTimeoutMs)
      : await firstCut(
          app.url,
          "Pirate captain",
          scenario,
          "Draft and review",
          environment.filmTimeoutMs,
        );
    projectUrl = `${app.url}/api/projects/${job.projectId}`;
    cut = job;
    cut = await waitForFilm(
      projectUrl,
      environment.filmTimeoutMs ?? 6 * 60 * 60 * 1000,
      snapshot,
    );
    stop.abort();
    await sampling;
    const elapsedMs = Date.now() - stats.startedAt;
    if (cut.status !== "ready") throw Error(cut.error ?? cut.status);
    expect(cut.id).toBe(job.id);
    if (draft) expect(cut.approvedDraftId).toBe(draft.cut.id);
    else
      expect(cut).toMatchObject({
        pass: "draft",
        reviewDraft: true,
        target: { width: 1024, height: 576, fps: 24 },
      });
    expect(takes).toHaveLength(cut.takeIds.length);
    for (const take of takes) {
      const index = cut.takeIds.indexOf(take.id);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(take.settings).toMatchObject({ width, height });
      if (draft) {
        const approved = draft.takes.find(
          (t) => t.id === draft.cut.takeIds[index],
        );
        if (!approved) throw Error("Missing approved take");
        expect(take).toMatchObject({
          draftTakeId: approved.id,
          shotId: approved.shotId,
          profile: approved.profile,
          seed: approved.seed,
          prompt: approved.prompt,
          references: approved.references,
          settings: { ...approved.settings, width, height },
        });
      }
    }
    const ready = cut;
    const media = await withBrowser(async (page) => {
      await reviewPage(page, app.url, ready.projectId);
      if (!draft)
        await expect(
          page.getByRole("button", { name: "Render final" }),
        ).toBeEnabled({ timeout: 60000 });
      else
        await expect(page.getByLabel("Draft player")).toHaveAttribute(
          "src",
          `/api/films/${draft.cut.id}/media`,
        );
      const exported = await exportCut(
        page,
        ready.id,
        pass,
        path.join(dir, `${pass}.mp4`),
        20,
        width,
        height,
        24,
      );
      const submissions = await Promise.all(
        takes.map((t) => h3Submission(page, backend, t)),
      );
      return { ...exported, submissions };
    });
    await save(dir, `${pass}.json`, {
      status: "awaiting review",
      ...report(),
      elapsedMs,
      ...media,
    });
    await save(dir, `${pass}-review.json`, {
      cutId: cut.id,
      sha256: media.sha256,
      ...criteria,
      watchedWithSound: false,
      observations: "",
      reviewSeconds: null,
      approveFinal: draft ? undefined : false,
    });
  } catch (error) {
    let snapshotError: string | undefined;
    if (projectUrl && cut) {
      try {
        const state = await get<FilmState>(`${projectUrl}/films`);
        await snapshot(state.latest ?? cut);
      } catch (failure) {
        snapshotError = String(failure);
      }
    }
    const evidence = report();
    await save(dir, `${pass}.json`, {
      ...evidence,
      snapshotError,
      costIncomplete: evidence.costIncomplete || !!snapshotError,
      status:
        cut?.pauseRequested || cut?.status === "review" ? "paused" : "failed",
      error: error instanceof Error ? error.message : String(error),
    });
    throw error;
  } finally {
    stop.abort();
    await sampling;
    await app.stop();
  }
}
