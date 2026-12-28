import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";
import { startStudio } from "../tests/studio.ts";
import {
  exportCut,
  firstCut,
  h3Submission,
  get,
  waitForFilm,
  withBrowser,
} from "./first-cut.ts";
import {
  dedicatedGenerator,
  prepareLocalLibrary,
  releaseStudyPlanner,
  requireManagedPlanner,
} from "./local-studio.ts";
import { sample } from "./h3-protocol.ts";
import type { Cut, FilmState } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";
import type { ImageAsset } from "../shared/opening.ts";

const formats = {
  low: { preset: "wide", width: 512, height: 288 },
  high: { preset: "wide-large", width: 1024, height: 576 },
} as const;
const briefs = {
  cyclist: {
    seconds: 40,
    scenario:
      "At dusk a cyclist parks outside a signal box, enters, lights a lamp and looks back at the bicycle.",
  },
  courier: {
    seconds: 60,
    scenario:
      "A courier tells a watchmaker “This is yours,” hands over a red box and leaves. Alone, the watchmaker opens it and finds a ticking watch.",
  },
};
type Fixture = { backend: string; planner: string; filmTimeoutMs: number };
const problem = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

function stoppedStatus(job?: Cut) {
  if (job?.pauseRequested || job?.status === "review") return "paused";
  if (job?.status === "cancelled") return "cancelled";
  if (job && ["preparing", "rendering", "assembling"].includes(job.status))
    return "interrupted";
  return "failed";
}

async function verify(
  study: {
    dir: string;
    url: string;
    backend: string;
    jobId: number;
    seconds: number;
    format: (typeof formats)[keyof typeof formats];
  },
  state: FilmState,
  takes: Take[],
) {
  const { dir, url, backend, jobId, seconds, format } = study;
  const finalSize = { width: format.width, height: format.height, fps: 24 };
  const { current } = state;
  if (!current || current.id !== jobId || state.latest?.id !== jobId)
    throw Error("Missing original direct final.");
  expect(current).toMatchObject({
    status: "ready",
    settings: finalSize,
    delivery: { direct: true, review: false },
    board: { brief: { runtime: seconds } },
  });
  expect(state.retained).toBeUndefined();
  expect(
    current.automatic ?? current.pass ?? current.approvedDraftId,
  ).toBeUndefined();
  expect(current.repair?.decisions ?? []).toHaveLength(0);
  expect(current.manualSelections ?? []).toHaveLength(0);
  expect(takes).toHaveLength(current.board.shots.length);
  expect(new Set(takes.map((t) => t.id))).toEqual(new Set(current.takeIds));
  const prompts = takes.map((t) => t.submission?.promptId);
  expect(prompts.every(Boolean)).toBe(true);
  expect(new Set(prompts).size).toBe(takes.length);
  return withBrowser(async (page) => {
    await page.goto(`${url}?project=${current.projectId}`);
    await page.getByRole("button", { name: "Review & export" }).click();
    const media = await exportCut(
      page,
      current.id,
      "final",
      path.join(dir, "final.mp4"),
      seconds,
      finalSize.width,
      finalSize.height,
      finalSize.fps,
      "advisory",
    );
    const submissions = [];
    for (const take of takes) {
      expect(take.draftTakeId).toBeUndefined();
      expect(take.settings).toMatchObject(finalSize);
      submissions.push(await h3Submission(page, backend, take));
    }
    return { final: { cutId: current.id, ...media }, submissions };
  });
}

export async function qualifyLongFilm(
  dir: string,
  name: keyof typeof briefs,
  mode: "live" | Fixture,
  quality: keyof typeof formats = "low",
) {
  const format = formats[quality];
  const fixture = mode === "live" ? undefined : mode;
  if (
    fixture &&
    [fixture.backend, fixture.planner].some(
      (s) =>
        !/^http:\/\/127\.0\.0\.1:[1-9]\d*(?:\/v1)?$/.test(s) ||
        Number(new URL(s).port) < 1024 ||
        new URL(s).port === "8189",
    )
  )
    throw Error("Use isolated loopback fixtures only.");
  await mkdir(dir);
  const { scenario, seconds } = briefs[name];
  const library = path.join(dir, "library");
  const stats = { startedAt: Date.now(), samples: 0 };
  const stop = new AbortController();
  let sampling: Promise<void> | undefined;
  let app: Awaited<ReturnType<typeof startStudio>> | undefined;
  let environment:
    | Awaited<ReturnType<typeof dedicatedGenerator>>
    | { backend: string; fixture: true }
    | undefined;
  let state: FilmState | undefined;
  let accepted: Cut | undefined;
  let takes: Take[] | undefined;
  let images: ImageAsset[] | undefined;
  const warnings: string[] = [];
  const record = () => ({
    name,
    scenario,
    seconds,
    format,
    environment,
    state,
    takes,
    images,
    warnings,
    ...stats,
    totalSeconds: (Date.now() - stats.startedAt) / 1000,
    evaluationSeconds: 0,
    reviewStatus: "skipped",
    // The driver has no control actions after submission. Reject observable
    // changes and leave the intervention count unknown on stopped attempts.
    interventionSource: "isolated driver and operator record",
    referenceRenders: images?.filter((i) => i.generated).length ?? null,
    videoRenders: takes?.filter((t) => t.submission?.promptId).length ?? null,
    generatedSeconds:
      takes?.reduce(
        (s, t) =>
          s +
          (t.media?.frames && t.media.fps ? t.media.frames / t.media.fps : 0),
        0,
      ) ?? null,
    costIncomplete:
      !images ||
      !takes ||
      // The studio can clear a failed reference after backend acceptance.
      // Completed images alone only establish a lower bound at this stage.
      state?.latest?.firstCut?.stage === "Preparing references" ||
      takes.some(
        (t) =>
          t.submission &&
          (!t.submission.promptId || !t.media?.frames || !t.media.fps),
      ),
    avoidedFinalRetakes: null,
  });
  const save = async <T extends object>(result: T) => {
    await writeFile(
      path.join(dir, "result.json"),
      JSON.stringify(result, null, 2),
    );
    return result;
  };
  try {
    environment = fixture
      ? { backend: fixture.backend, fixture: true }
      : await dedicatedGenerator();
    if (!fixture) await prepareLocalLibrary(library);
    const { backend } = environment;
    sampling = sample(backend, stats, stop.signal);
    app = await startStudio(library, backend, {
      NODE_OPTIONS: undefined,
      FILMMAKER_MANAGE_QWEN: fixture ? "0" : "1",
      FILMMAKER_PLANNER_BASE_URL: fixture?.planner,
      FILMMAKER_PLANNER_API_KEY: undefined,
      OPENAI_API_KEY: undefined,
    });
    if (!fixture) await requireManagedPlanner(app.url);
    // firstCut closes Chrome as soon as the studio accepts the job.
    const job = await firstCut(app.url, name, scenario, "Direct final", {
      timeoutMs: fixture?.filmTimeoutMs,
      runtime: seconds,
      format,
    });
    accepted = job;
    const project = `${app.url}/api/projects/${job.projectId}`;
    await writeFile(
      path.join(dir, "started.json"),
      JSON.stringify({ name, scenario, seconds, job, ...stats }, null, 2),
    );
    try {
      await waitForFilm(project, fixture?.filmTimeoutMs ?? 18 * 60 * 60 * 1000);
    } finally {
      state = await get<FilmState>(`${project}/films`);
      takes = await get<Take[]>(`${project}/takes`);
      images = await get<ImageAsset[]>(`${project}/images`);
    }
    const latest = state.latest;
    if (latest?.status !== "ready" || latest.pauseRequested)
      throw Error(latest?.error ?? latest?.status ?? "Missing job");
    expect(latest.board.brief.scenario).toBe(scenario);
    const media = await verify(
      { dir, url: app.url, backend, jobId: job.id, seconds, format },
      state,
      takes,
    );
    if (media.final.audioWarning) warnings.push(media.final.audioWarning);
    const evidence = record();
    const { deliveredSeconds } = media.final;
    return await save({
      ...evidence,
      ...media,
      status: "delivered" as const,
      interventions: 0,
      deliveredSeconds,
      generatedPerDeliveredSecond:
        evidence.costIncomplete || evidence.generatedSeconds === null
          ? null
          : evidence.generatedSeconds / deliveredSeconds,
    });
  } catch (error) {
    if (!fixture && app)
      await releaseStudyPlanner(app.pid).catch((e) =>
        warnings.push(problem(e)),
      );
    return await save({
      ...record(),
      status: stoppedStatus(state?.latest ?? accepted),
      interventions: null,
      reason: problem(error),
      deliveredSeconds: 0,
    });
  } finally {
    stop.abort();
    await sampling;
    await app?.stop();
  }
}
