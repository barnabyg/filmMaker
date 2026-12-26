import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import type { Cut, FilmState } from "../shared/film.ts";
import type { WorkflowGraph } from "../server/generator.ts";
import { startStudio } from "../tests/studio.ts";
import type { Take } from "../shared/types.ts";
import { sample, submittedReferences } from "./h3-pairs.ts";
import { prepareLocalLibrary } from "./local-studio.ts";
import type { PlannerConfiguration } from "../shared/configuration.ts";
import {
  firstCut,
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

type Environment = { backend: string; planner?: string };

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
  try {
    await writeFile(
      path.join(dir, "approval.json"),
      JSON.stringify({ ...review, approvedAt: Date.now() }, null, 2),
      { flag: "wx" },
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST")
      throw Error(
        "Final already requested. Check saved evidence and the generator.",
      );
    throw error;
  }
  return run(dir, environment, draft);
}

async function reviewPage(page: Page, url: string, projectId: string) {
  await page.goto(`${url}?project=${projectId}`);
  await page.getByRole("button", { name: "Review & export" }).click();
}

async function promote(url: string, draft: Draft) {
  const { cut } = draft;
  const project = `${url}/api/projects/${cut.projectId}`;
  const state = await get<FilmState>(`${project}/films`);
  expect(state.latest).toEqual(cut);
  expect(state.current).toEqual(cut);
  expect(await get<Take[]>(`${project}/takes`)).toEqual(draft.takes);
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
    await expect(page.getByLabel("Draft approval")).toContainText(
      `Approve cut ${cut.id}`,
    );
    return submitFilm(page, "Render final");
  });
}

async function submission(page: Page, backend: string, take: Take) {
  const { id, draftTakeId, seed, prompt, settings, references } = take;
  const job = take.submission?.promptId;
  if (!job || !references?.length)
    throw Error("No H3 submission or references");
  const history = await get<
    Record<string, { prompt: [number, string, WorkflowGraph] }>
  >(`${backend}/history/${encodeURIComponent(job)}`);
  const graph = history[job]?.prompt[2];
  expect(graph["136"].inputs).toMatchObject({
    prompt,
    width: settings.width,
    height: settings.height,
    length: settings.frames,
  });
  expect(graph["129"].inputs.noise_seed).toBe(seed);
  const loaders = references.map((_, i) => {
    const input = graph["136"].inputs[`ref_images.ref_image_${i}`];
    if (!Array.isArray(input) || typeof input[0] !== "string")
      throw Error("Missing H3 picture input");
    return input[0];
  });
  const referenceHashes = await submittedReferences(
    page,
    backend,
    graph,
    loaders,
  );
  expect(referenceHashes).toEqual(references.map((r) => r.image.sha256));
  return { id, draftTakeId, seed, referenceHashes, graph };
}

async function run(dir: string, environment: Environment, draft?: Draft) {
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
  const report = () => ({
    ...stats,
    elapsedMs: Date.now() - stats.startedAt,
    scenario,
    environment,
    cut,
    takes,
    videoRenders: takes.filter((t) => t.submission?.promptId).length,
    generatedSeconds: takes.reduce(
      (sum, t) =>
        sum +
        (t.media?.frames && t.media.fps ? t.media.frames / t.media.fps : 0),
      0,
    ),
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
      ? await promote(app.url, draft)
      : await firstCut(app.url, "Pirate captain", scenario, "Draft and review");
    const projectUrl = `${app.url}/api/projects/${job.projectId}`;
    cut = job;
    cut = await waitForFilm(projectUrl, 6 * 60 * 60 * 1000);
    stop.abort();
    await sampling;
    const elapsedMs = Date.now() - stats.startedAt;
    const all = await get<Take[]>(`${projectUrl}/takes`);
    takes = all.filter((t) => !draft?.cut.takeIds.includes(t.id));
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
        takes.map((t) => submission(page, backend, t)),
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
    await save(dir, `${pass}.json`, {
      ...report(),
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
