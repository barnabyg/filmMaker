import { mkdir, writeFile, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { startStudio, fixtureVision } from "../tests/studio.ts";
import { scenario as controlled } from "../tests/cyclist.ts";
import { expect } from "@playwright/test";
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
  requireManagedPlanner,
} from "./local-studio.ts";
import { sample } from "./h3-pairs.ts";
import { automaticOption } from "../shared/automatic.ts";
import type { FilmState, Cut } from "../shared/film.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import type { Take } from "../shared/types.ts";

const draftSize = { width: 512, height: 288, fps: 24 };
const finalSize = { width: 1024, height: 576, fps: 24 };

const cyclist =
  "A 40-second film. At dusk a cyclist parks outside a signal box, enters, lights a lamp and looks back at the bicycle.";
const briefs = {
  cyclist,
  courier:
    "A 60-second film. A courier tells a watchmaker “This is yours,” hands over a red box and leaves. Alone, the watchmaker opens it and finds a ticking watch.",
  recovery: cyclist,
  mixed: controlled,
};

async function availability(dir: string, env: NodeJS.ProcessEnv) {
  // Never open the UI or connect the study library to external services for eligibility checks.
  const probe = await startStudio(path.join(dir, "probe"), undefined, {
    ...env,
    FILMMAKER_MANAGE_QWEN: "0",
  });
  try {
    const response = await fetch(`${probe.url}/api/projects`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Check availability" }),
      signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw Error(await response.text());
    const { id } = await response.json();
    const project = `${probe.url}/api/projects/${id}`;
    const state = await get<FilmState>(`${project}/films`);
    const board = await get<Storyboard>(`${project}/storyboard`);
    return automaticOption(state.automatic, board, draftSize, finalSize);
  } finally {
    await probe.stop();
  }
}

type Case = keyof typeof briefs;
type Fixture = {
  backend: string;
  planner: string;
  reviews: object;
  filmTimeoutMs: number;
};

function criteria(name: Case) {
  const common = { orderedActions: "", continuity: "", sound: "" };
  return name === "courier"
    ? {
        ...common,
        courierSpeaks: "",
        exactLine: "",
        redBoxOwnership: "",
        departureBeforeReveal: "",
        tickingWatch: "",
      }
    : {
        ...common,
        entersFromOutside: "",
        bicycleOutside: "",
        lampLights: "",
        looksBack: "",
      };
}

const save = (dir: string, file: string, value: object) =>
  writeFile(path.join(dir, file), JSON.stringify(value, null, 2));
const problem = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

async function verify(
  dir: string,
  url: string,
  name: Case,
  state: FilmState,
  qualification: string,
  backend: string,
  takes: Take[],
) {
  const { current, retained } = state;
  if (
    !current ||
    !retained ||
    current.id !== state.latest?.id ||
    current.approvedDraftId !== retained.id
  )
    throw Error("Missing approved draft or finished film.");
  const seconds = name === "courier" ? 60 : 40;
  return withBrowser(async (page) => {
    await page.goto(`${url}?project=${current.projectId}`);
    await page.getByRole("button", { name: "Review & export" }).click();
    const check = async (cut: Cut, pass: "draft" | "final") => {
      const size = pass === "draft" ? draftSize : finalSize;
      expect(cut).toMatchObject({
        status: "ready",
        settings: size,
        automatic: { qualification },
      });
      expect(cut.repair?.passed).toBeTruthy();
      expect(cut.repair?.attention).toBeFalsy();
      expect(cut.manualSelections?.length ?? 0).toBe(0);
      expect(cut.automatic?.acceptedAt).toBeUndefined();
      const media = await exportCut(
        page,
        cut.id,
        pass,
        path.join(dir, `${pass}.mp4`),
        seconds,
        size.width,
        size.height,
        size.fps,
      );
      return { cutId: cut.id, ...media };
    };
    const draft = await check(retained, "draft");
    const final = await check(current, "final");
    const submissions = [];
    for (const take of takes)
      submissions.push(await h3Submission(page, backend, take));
    const sheet = ({ cutId, sha256 }: typeof draft) => ({
      cutId,
      sha256,
      watchedWithSound: false,
      criteria: criteria(name),
      observations: "",
      reviewSeconds: null,
    });
    await save(dir, "review.json", {
      draft: sheet(draft),
      final: sheet(final),
    });
    return {
      draft,
      final,
      submissions,
      deliveredSeconds: final.deliveredSeconds,
    };
  });
}

export async function qualifyLongFilm(
  dir: string,
  name: Case,
  mode: "live" | "probe" | Fixture,
) {
  const fixture = typeof mode === "object" ? mode : undefined;
  await mkdir(dir);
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
  const env = {
    NODE_OPTIONS: fixture ? "--import ./tests/automatic-fixture.ts" : undefined,
    REVIEWS: JSON.stringify(fixture?.reviews),
    ...(fixture && {
      FILMMAKER_MANAGE_QWEN: "0",
      ...fixtureVision(fixture.planner),
      FILMMAKER_WHISPER_CLI: undefined,
      FILMMAKER_WHISPER_MODEL: undefined,
    }),
    FILMMAKER_PLANNER_BASE_URL: fixture?.planner,
    FILMMAKER_PLANNER_API_KEY: undefined,
    OPENAI_API_KEY: undefined,
  };
  const scenario = briefs[name];
  const { id, reason } = await availability(dir, env);
  // A paired workflow record cannot establish the scenario-specific
  // unattended evidence required by #89. Keep the fixture path isolated.
  const missing =
    name === "courier"
      ? [
          "speaker and line timing",
          "handover and ownership",
          "departure before the concealed watch",
          "audible ticking",
        ]
      : name === "mixed"
        ? ["mixed workflow continuation"]
        : [
            "entrance direction",
            "bicycle outside",
            "lamp ignition and persistence",
            "view back",
          ];
  if ((!fixture && missing.length) || !id || name === "mixed") {
    const result = {
      scenario,
      status: "unsupported",
      reason:
        name === "mixed"
          ? "Automatic unavailable for the mixed Wan/H3 control. A single qualified workflow is required."
          : [
              reason,
              `Automatic unavailable without independent controls for ${missing.join(", ")}.`,
            ]
              .filter(Boolean)
              .join(" "),
      missingControls: missing,
      videoRenders: 0,
      deliveredSeconds: 0,
    };
    await save(dir, "result.json", result);
    return result;
  }

  if (mode === "probe")
    throw Error("This study now has a qualified workflow. No jobs submitted.");
  try {
    return await run(dir, name, scenario, id, env, fixture);
  } catch (error) {
    const result = {
      name,
      scenario,
      status: "failed",
      reason: problem(error),
      deliveredSeconds: 0,
    };
    await save(dir, "result.json", result);
    return result;
  }
}

async function activeDraft(project: string, timeoutMs = 6 * 60 * 60 * 1000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { latest } = await get<FilmState>(`${project}/films`);
    if (
      !latest?.pass ||
      latest.pauseRequested ||
      !["preparing", "rendering"].includes(latest.status)
    )
      break;
    const active = (await get<Take[]>(`${project}/takes`)).find(
      (t) => t.status === "rendering" && t.submission?.promptId,
    );
    if (active?.submission?.promptId)
      return { takeId: active.id, promptId: active.submission.promptId };
    await sleep(250);
  }
}

function directEstimate(takes: Take[], final: Cut) {
  let renderMs = 0;
  for (const id of final.takeIds) {
    const take = takes.find((t) => t.id === id);
    if (!take?.draftTakeId || !take.renderStartedAt || !take.renderFinishedAt)
      return null;
    renderMs += take.renderFinishedAt - take.renderStartedAt;
  }
  return { videoRenders: final.takeIds.length, renderMs };
}

async function run(
  dir: string,
  name: Case,
  scenario: string,
  id: string,
  env: NodeJS.ProcessEnv,
  fixture?: Fixture,
) {
  const environment = fixture
    ? { backend: fixture.backend, fixture: true }
    : await dedicatedGenerator();
  const library = path.join(dir, "library");
  if (!fixture) await prepareLocalLibrary(library);
  const launch = () => startStudio(library, environment.backend, env);
  let app = await launch();
  const stop = new AbortController();
  const stats = { startedAt: Date.now(), samples: 0 };
  const sampling = sample(environment.backend, stats, stop.signal);
  try {
    if (!fixture) await requireManagedPlanner(app.url);
    const job = await firstCut(
      app.url,
      name,
      scenario,
      "Automatic",
      fixture?.filmTimeoutMs,
    );
    const endpoint = () => `${app.url}/api/projects/${job.projectId}`;
    const interrupted =
      name === "recovery"
        ? await activeDraft(endpoint(), fixture?.filmTimeoutMs)
        : undefined;
    if (interrupted) {
      await app.stop();
      await save(dir, "interrupted.json", interrupted);
      app = await launch();
    }
    const project = endpoint();
    let failure: string | undefined;
    try {
      await waitForFilm(project, fixture?.filmTimeoutMs ?? 18 * 60 * 60 * 1000);
    } catch (error) {
      failure = problem(error);
    }
    stop.abort();
    await sampling;
    const elapsedMs = Date.now() - stats.startedAt;
    const state = await get<FilmState>(`${project}/films`);
    const takes = await get<Take[]>(`${project}/takes`);
    const generatedSeconds = takes.reduce(
      (s, t) =>
        s + (t.media?.frames && t.media.fps ? t.media.frames / t.media.fps : 0),
      0,
    );
    const evidence = {
      name,
      scenario,
      environment,
      state,
      takes,
      elapsedMs,
      ...stats,
      attempt: state.latest?.repair?.decisions.length
        ? "repaired"
        : "first-pass",
      interventions: 0,
      videoRenders: takes.filter((t) => t.submission?.promptId).length,
      generatedSeconds,
      avoidedFinalRetakes: null,
      finalRetakes:
        state.latest?.repair?.decisions
          .filter((d) => d.pass === "final")
          .flatMap((d) => d.renders).length ?? 0,
    };
    const { latest } = state;
    if (
      latest &&
      (latest.status === "review" ||
        latest.pauseRequested ||
        (latest.status === "ready" && latest.repair?.attention))
    ) {
      const result = {
        ...evidence,
        status: "paused",
        reason: latest.repair?.attention ?? latest.error ?? "Needs attention.",
        deliveredSeconds: 0,
      };
      await save(dir, "result.json", result);
      return result;
    }
    try {
      if (failure || latest?.status !== "ready")
        throw Error(failure ?? latest?.error ?? latest?.status);
      if (name === "recovery") {
        if (!interrupted)
          throw Error("Could not interrupt an accepted draft job.");
        expect(takes.find((t) => t.id === interrupted.takeId)).toMatchObject({
          status: "ready",
          submission: { promptId: interrupted.promptId },
        });
      }
      const prompts = takes.map((t) => t.submission?.promptId);
      expect(prompts.every(Boolean)).toBe(true);
      expect(new Set(prompts).size).toBe(prompts.length);
      const repairs = latest.repair?.decisions.flatMap((d) => d.renders) ?? [];
      expect(prompts).toHaveLength(2 * latest.takeIds.length + repairs.length);
      const media = await verify(
        dir,
        app.url,
        name,
        state,
        id,
        environment.backend,
        takes,
      );
      const result = {
        ...evidence,
        ...media,
        status: "awaiting review",
        recovered: interrupted,
        directEstimate: directEstimate(takes, latest),
        generatedPerDeliveredSecond: generatedSeconds / media.deliveredSeconds,
      };
      await save(dir, "result.json", result);
      return result;
    } catch (error) {
      const result = {
        ...evidence,
        status: "failed",
        reason: problem(error),
        deliveredSeconds: 0,
      };
      await save(dir, "result.json", result);
      return result;
    }
  } finally {
    stop.abort();
    await sampling;
    await app.stop();
  }
}

export async function scoreLongFilm(dir: string) {
  const load = async (name: string) =>
    JSON.parse(await readFile(path.join(dir, name), "utf8"));
  const run: Awaited<ReturnType<typeof qualifyLongFilm>> =
    await load("result.json");
  if (
    !("draft" in run) ||
    run.status !== "awaiting review" ||
    run.interventions !== 0
  )
    throw Error("A verified unattended run is required.");
  const review = await load("review.json");
  const disagreements: string[] = [],
    inconclusive: string[] = [];
  let reviewSeconds = 0;
  for (const pass of ["draft", "final"] as const) {
    const cut = pass === "draft" ? run.state.retained : run.state.current;
    const score = review[pass];
    const hash = createHash("sha256")
      .update(await readFile(path.join(dir, `${pass}.mp4`)))
      .digest("hex");
    if (
      !cut?.repair?.passed ||
      cut.repair.attention ||
      cut.automatic?.acceptedAt ||
      !cut.automatic?.qualification ||
      cut.id !== run[pass].cutId ||
      score?.cutId !== cut.id ||
      hash !== run[pass].sha256 ||
      hash !== score.sha256
    )
      throw Error(`Review must match the verified automatic ${pass}.`);
    if (
      score.watchedWithSound !== true ||
      !Number.isFinite(score.reviewSeconds) ||
      score.reviewSeconds <= 0 ||
      typeof score.observations !== "string" ||
      !score.observations.trim()
    )
      throw Error(`Incomplete ${pass} review.`);
    reviewSeconds += score.reviewSeconds;
    for (const key of Object.keys(criteria(run.name))) {
      const mark = score.criteria?.[key];
      const label = `${pass}.${key}`;
      if (mark === "fail") disagreements.push(label);
      else if (mark === "inconclusive") inconclusive.push(label);
      else if (mark !== "pass") throw Error(`Incomplete review of ${label}.`);
    }
  }
  const report = {
    outcome: disagreements.length
      ? "failed"
      : inconclusive.length
        ? "inconclusive"
        : "fixture" in run.environment
          ? "synthetic"
          : "passed",
    disagreements,
    inconclusive,
    reviewSeconds,
    totalSeconds: run.elapsedMs / 1000 + reviewSeconds,
    automatic: {
      draft: run.state.retained?.repair,
      final: run.state.current?.repair,
    },
    review,
    attempt: run.attempt,
    directEstimate: run.directEstimate,
    avoidedFinalRetakes: run.avoidedFinalRetakes,
  };
  await save(dir, "report.json", report);
  return report;
}
