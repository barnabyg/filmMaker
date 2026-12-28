import { access, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import { cutTimeline, type Cut, type FilmState } from "../shared/film.ts";
import { h3Graph, h3Loaders } from "../server/h3.ts";
import { reportPirate, pirateWarnings } from "./pirate-report.ts";
import { runQualification } from "../tests/run-qualification.ts";
import { startStudio, fixtureVision } from "../tests/studio.ts";
import { pirateVersion } from "./temporal.ts";
import type { VisualAssessment } from "../shared/visual-review.ts";

import type { Take } from "../shared/types.ts";
import { sample } from "./h3-pairs.ts";
import {
  prepareLocalLibrary,
  requireManagedPlanner,
  releaseStudyPlanner,
} from "./local-studio.ts";
import {
  firstCut,
  h3Submission,
  get,
  waitForFilm,
  withBrowser,
  exportCut,
  submitFilm,
} from "./first-cut.ts";

import {
  pirateScenario as scenario,
  isPirateScenario,
} from "./pirate-shots.ts";
const save = (dir: string, file: string, data: object) =>
  writeFile(path.join(dir, file), JSON.stringify(data, null, 2));

interface Draft {
  cut: Cut;
  sha256: string;
  takes: Take[];
  status: string;
  scoreSha256?: string;
  reviewStatus?: "skipped" | "unavailable" | "completed" | "pending";
  warnings?: string[];
  repairedShot?: number;
  submissions: Awaited<ReturnType<typeof h3Submission>>[];
}

function checkSubmissions({
  cut,
  takes,
  submissions,
}: Pick<Draft, "cut" | "takes" | "submissions">) {
  expect(submissions).toHaveLength(cut.takeIds.length);
  for (const id of cut.takeIds) {
    const take = takes.find((t) => t.id === id);
    const submitted = submissions.find((s) => s.id === id);
    if (!take?.references?.length || !submitted)
      throw Error("Missing submitted H3 graph or references.");
    expect(submitted.referenceHashes).toEqual(
      take.references.map((r) => r.image.sha256),
    );
    // The loader names are assigned on upload. Their content hashes were
    // measured from ComfyUI by h3Submission. Check every other input as sent.
    const expected = h3Graph(take);
    for (const loader of h3Loaders.slice(0, take.references.length))
      expected[loader].inputs.image = submitted.graph[loader].inputs.image;
    expect(
      submitted.graph,
      "Check the submitted H3 graph against the saved take.",
    ).toEqual(expected);
  }
}

type Environment = {
  backend: string;
  planner?: string;
  filmTimeoutMs?: number;
  vision?: { model: string; port: number };
  skipReview?: boolean;
  reviewStartupError?: string;
};

export async function pirateDraft(
  dir: string,
  environment: Environment,
  retry = false,
) {
  if (retry) {
    const raw = await readFile(path.join(dir, "draft.json"), "utf8");
    const { status, cut, videoRenders } = JSON.parse(raw);
    if (
      status !== "failed" ||
      cut?.status !== "failed" ||
      cut.pass !== "draft" ||
      !cut.reviewDraft ||
      cut.firstCut?.stage !== "Writing prompts" ||
      cut.firstCut.reference ||
      !isPirateScenario(cut.board.brief.scenario) ||
      cut.board.shots.length ||
      videoRenders !== 0 ||
      cut.takeIds.length ||
      !Number.isSafeInteger(cut.id)
    )
      throw Error(
        "Retry requires failed prompt writing with no video submissions.",
      );
    await access(path.join(dir, "library", "library.sqlite"));
    const archive = path.join(dir, `draft-attempt-${cut.id}.json`);
    if (!existsSync(archive)) await writeFile(archive, raw, { flag: "wx" });
    return run(dir, environment, undefined, cut);
  }
  await mkdir(dir);
  if (!environment.planner)
    await prepareLocalLibrary(path.join(dir, "library"));
  return run(dir, environment);
}

async function loadDraft(dir: string) {
  const load = async (file: string) =>
    JSON.parse(await readFile(path.join(dir, file), "utf8"));
  const draft: Draft = await load("draft.json");
  if (
    draft.status !== "awaiting review" ||
    createHash("sha256")
      .update(await readFile(path.join(dir, "draft.mp4")))
      .digest("hex") !== draft.sha256
  )
    throw Error("Explicit approval must identify the exact draft.");
  checkSubmissions(draft);
  if (
    !draft.scoreSha256 &&
    (draft.reviewStatus === "skipped" ||
      draft.reviewStatus === "unavailable" ||
      draft.reviewStatus === "pending")
  )
    return { draft, score: undefined, digest: undefined };
  const raw = await readFile(path.join(dir, "draft-score.json"));
  const score = JSON.parse(raw.toString());
  const digest = createHash("sha256").update(raw).digest("hex");
  if (
    score.pass !== "draft" ||
    score.version !== pirateVersion ||
    score.sha256 !== draft.sha256 ||
    score.cutId !== draft.cut.id ||
    draft.scoreSha256 !== digest
  )
    throw Error(
      "Draft evidence has changed. Check the saved score before approval.",
    );
  return { draft, score, digest };
}

type Repair = { first: Draft; position: number };

export async function repairPirate(dir: string, environment: Environment) {
  const { draft: first, score } = await loadDraft(dir);
  if (
    first.repairedShot ||
    existsSync(path.join(dir, "repair")) ||
    existsSync(path.join(dir, "approval.json"))
  )
    throw Error("Already approved or already attempted a repair.");
  if (score?.verdict !== "fail" || !score.failed.length || !score.complete)
    throw Error(
      "Only a proven failure with complete evaluator coverage permits a selective retake.",
    );
  const positions = new Set<number>();
  function mark(frame: number) {
    const position = score.shots.find(
      (s: { startFrame: number; endFrame: number }) =>
        s.startFrame <= frame && frame < s.endFrame,
    )?.shot;
    if (!position) throw Error("No single shot identified for repair.");
    positions.add(position);
  }
  for (const key of score.failed) {
    if (key === "plan") {
      const checks: VisualAssessment[] = score.plan.assessments;
      if (checks.some((c) => c.join?.verdict === "fail"))
        throw Error("A failed join cannot identify one affected shot.");
      const failed = checks.filter((c) => c.shot.verdict === "fail");
      if (!failed.length) throw Error("Missing failure location.");
      for (const c of failed) mark(c.shot.frame);
    } else if (key === "reveal" && score.earlyFrames?.length) {
      for (const frame of score.earlyFrames) mark(frame);
    } else if (
      key === "appearance" ||
      key === "traits" ||
      key === "continuity"
    ) {
      if (!score.failedFrames?.length)
        throw Error("Missing comparison locations.");
      for (const frame of score.failedFrames) mark(frame);
    } else
      throw Error("The failure cannot be attributed to one affected shot.");
  }
  const [position] = positions;
  if (positions.size !== 1) throw Error("Repair requires one affected shot.");
  const target = first.cut.board.shots[position - 1];
  if (
    !target ||
    target.locked ||
    target.continuation?.takeId ||
    first.cut.board.shots.some(
      (s) => s.continuation?.shotId === target.id && !s.continuation.takeId,
    )
  )
    throw Error(
      "A locked shot or dependent continuation cannot be changed in one selective retake.",
    );
  const repair = path.join(dir, "repair");
  await mkdir(repair);
  // Preserve the first selection, its exports and its score. The studio is stopped.
  await cp(path.join(dir, "library"), path.join(repair, "library"), {
    recursive: true,
    errorOnExist: true,
    force: false,
  });
  await run(repair, environment, undefined, undefined, { first, position });
  return repair;
}

async function retake(
  url: string,
  { first, position }: Repair,
  timeout?: number,
) {
  const state = await get<FilmState>(
    `${url}/api/projects/${first.cut.projectId}/films`,
  );
  expect(state.latest).toEqual(first.cut);
  return withBrowser(async (page) => {
    await reviewPage(page, url, first.cut.projectId);
    await page.getByLabel(`Retake shot ${position}`, { exact: true }).check();
    await page.getByLabel("Retake seed").selectOption("fresh");
    await page.getByLabel("After batch succeeds").selectOption("automatic");
    return submitFilm(page, "Render 1 marked shot", timeout);
  });
}

export async function pirateFinal(
  dir: string,
  environment: Environment,
  approved?: Pick<Draft, "cut" | "sha256">,
) {
  const { draft, score, digest } = await loadDraft(dir);
  // Different selections can render byte-identical footage.
  if (
    !approved?.sha256 ||
    approved.sha256 !== draft.sha256 ||
    approved.cut?.id !== draft.cut.id ||
    approved.cut.projectId !== draft.cut.projectId
  )
    throw Error("Explicit approval must identify the exact draft.");
  expect(approved.cut).toEqual(draft.cut);
  const review = {
    cutId: draft.cut.id,
    sha256: approved.sha256,
    warnings: pirateWarnings(draft, score),
    scoreSha256: digest,
  };
  await access(path.join(dir, "library", "library.sqlite"));
  if (existsSync(path.join(dir, "final-score.json")))
    throw Error("Final already exported. Check saved evidence.");
  const prior = path.join(dir, "final.json");
  if (existsSync(prior)) {
    const raw = await readFile(prior);
    const previous = JSON.parse(raw.toString());
    if (previous.sha256)
      throw Error("Final already exported. Check saved evidence.");
    const archive = path.join(dir, `final-attempt-${previous.startedAt}.json`);
    if (!existsSync(archive)) await writeFile(archive, raw, { flag: "wx" });
  }
  return run(dir, environment, { ...draft, review });
}

async function reviewPage(page: Page, url: string, projectId: string) {
  await page.goto(`${url}?project=${projectId}`);
  await page.getByRole("button", { name: "Review & export" }).click();
}

type Approved = Draft & {
  review: {
    warnings: string[];
    cutId: number;
    sha256: string;
    scoreSha256?: string;
  };
};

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
    // Older approval receipts can also contain optional exception notes.
    expect(review.cutId).toBe(cut.id);
    expect(review.sha256).toBe(draft.sha256);
    expect(review.scoreSha256).toBe(draft.scoreSha256);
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

async function retryPrompts(url: string, previous: Cut, timeoutMs?: number) {
  const project = `${url}/api/projects/${previous.projectId}`;
  const state = await get<FilmState>(`${project}/films`);
  expect(state.latest).toEqual(previous);
  expect(await get<Take[]>(`${project}/takes`)).toEqual([]);
  return withBrowser(async (page) => {
    await page.goto(`${url}?project=${previous.projectId}`);
    await page.getByRole("button", { name: "Brief", exact: true }).click();
    await expect(page.getByLabel("Scenario")).toHaveValue(
      previous.board.brief.scenario,
    );
    await page
      .getByLabel("First cut mode")
      .selectOption({ label: "Draft and review" });
    return submitFilm(page, "Make first cut", timeoutMs);
  });
}

async function run(
  dir: string,
  environment: Environment,
  draft?: Approved,
  retry?: Cut,
  repair?: Repair,
) {
  const { backend, planner } = environment;
  const pass = draft ? "final" : "draft";
  const [width, height] = draft ? [1024, 576] : [512, 288];
  const app = await startStudio(path.join(dir, "library"), backend, {
    ...(planner && fixtureVision(planner)),
    FILMMAKER_PLANNER_BASE_URL: planner,
    FILMMAKER_PLANNER_API_KEY: undefined,
    OPENAI_API_KEY: undefined,
  });
  const stop = new AbortController();
  const approvalFile = path.join(dir, "approval.json");
  const alreadyApproved = existsSync(approvalFile);
  const stats = {
    startedAt: Date.now(),
    samples: 0,
    reopenedDuringJob: false,
    repairedShot: repair?.position,
    previousAttempt: retry?.id,
  };
  const sampling = sample(backend, stats, stop.signal);
  let cut: Cut | undefined;
  let takes: Take[] = [];
  let measured = false;
  let projectUrl: string | undefined;
  async function snapshot(latest: Cut) {
    cut = latest;
    const all = await get<Take[]>(`${projectUrl}/takes`);
    takes = all.filter((t) => !draft?.takes.some((prior) => prior.id === t.id));
    measured = true;
  }
  const generated = () =>
    takes.filter((t) => !repair?.first.cut.takeIds.includes(t.id));
  const report = () => ({
    ...stats,
    interventions: draft || retry || repair ? 1 : 0,
    approved: !!draft && !alreadyApproved && existsSync(approvalFile),
    elapsedMs: Date.now() - stats.startedAt,
    scenario: cut?.board.brief.scenario ?? scenario,
    environment,
    cut,
    takes,
    costIncomplete:
      !measured ||
      generated().some(
        (t) =>
          t.submission?.sentAt &&
          (!t.submission.promptId || !t.media?.frames || !t.media.fps),
      ),
    videoRenders: measured
      ? generated().filter((t) => t.submission?.promptId).length
      : null,
    generatedSeconds: measured
      ? generated().reduce(
          (sum, t) =>
            sum +
            (t.media?.frames && t.media.fps ? t.media.frames / t.media.fps : 0),
          0,
        )
      : null,
    deliveredSeconds: 0,
  });
  try {
    if (!planner) await requireManagedPlanner(app.url);
    const job = repair
      ? await retake(app.url, repair, environment.filmTimeoutMs)
      : draft
        ? await promote(app.url, dir, draft, environment.filmTimeoutMs)
        : retry
          ? await retryPrompts(app.url, retry, environment.filmTimeoutMs)
          : await firstCut(
              app.url,
              "Pirate captain",
              scenario,
              "Draft and review",
              environment.filmTimeoutMs,
            );
    projectUrl = `${app.url}/api/projects/${job.projectId}`;
    cut = job;
    // firstCut closes its browser immediately after the studio accepts the job.
    if (!draft && !repair) {
      await withBrowser(async (page) => {
        await page.goto(`${app.url}?project=${job.projectId}`);
        await page
          .getByRole("button", { name: "Generate", exact: true })
          .click();
        await expect(
          page.getByLabel("Film job", { exact: true }),
        ).toBeVisible();
        const { latest } = await get<FilmState>(`${projectUrl}/films`);
        expect(latest?.id).toBe(job.id);
        stats.reopenedDuringJob =
          !!latest &&
          ["preparing", "rendering", "assembling"].includes(latest.status);
      });
    }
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
    expect(cut.board.brief.runtime).toBe(20);
    expect(cut.settings).toEqual({ width, height, fps: 24 });
    if (draft) {
      expect(cut.approvedDraftId).toBe(draft.cut.id);
      expect(cutTimeline(cut)).toEqual(cutTimeline(draft.cut));
    } else
      expect(cut).toMatchObject({
        pass: "draft",
        reviewDraft: true,
        target: { width: 1024, height: 576, fps: 24 },
      });
    expect(takes).toHaveLength(cut.takeIds.length + (repair ? 1 : 0));
    if (!draft) {
      expect(cut.approvedDraftId).toBeUndefined();
      for (const take of takes) expect(take.draftTakeId).toBeUndefined();
    }
    if (repair) {
      expect(generated()).toHaveLength(1);
      const i = repair.position - 1;
      const old = repair.first.takes.find(
        (t) => t.id === repair.first.cut.takeIds[i],
      );
      if (!old) throw Error("Missing original take.");
      const [replacement] = generated();
      expect(replacement).toMatchObject({
        prompt: old.prompt,
        shotId: old.shotId,
        references: old.references,
        settings: old.settings,
      });
      expect(replacement.seed).not.toBe(old.seed);
      expect(cut.takeIds).toEqual(
        repair.first.cut.takeIds.with(i, replacement.id),
      );
    }
    const { takeIds } = cut;
    const selected = takes.filter((t) => takeIds.includes(t.id));
    expect(selected).toHaveLength(cut.takeIds.length);
    for (const take of selected) {
      const index = cut.takeIds.indexOf(take.id);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(take.settings).toMatchObject({ width, height });
      expect(take.profile).toBe("h3-ref2va@1");
      expect(take.continuation).toBeUndefined();
      expect(take.prompt).toBe(cut.board.shots[index].prompt);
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
        expect(take.id).not.toBe(approved.id);
        expect(take.submission?.promptId).not.toBe(
          approved.submission?.promptId,
        );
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
        "advisory",
      );
      const submissions = await Promise.all(
        selected.map(
          (t) =>
            repair?.first.submissions.find((s) => s.id === t.id) ??
            h3Submission(page, backend, t),
        ),
      );
      return { ...exported, submissions };
    });
    checkSubmissions({ cut, takes, submissions: media.submissions });
    await save(dir, `${pass}.json`, {
      status: draft ? "delivered" : "awaiting review",
      reviewStatus:
        environment.skipReview && !environment.reviewStartupError
          ? "skipped"
          : "pending",
      warnings:
        media.peakDb > -50
          ? []
          : ["Possibly silent soundtrack (peak at or below -50 dBFS)."],
      ...report(),
      elapsedMs,
      ...media,
    });
  } catch (error) {
    if (retry && !cut) throw error;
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
        cut?.status === "cancelled"
          ? "cancelled"
          : cut?.pauseRequested || cut?.status === "review"
            ? "paused"
            : "failed",
      error: error instanceof Error ? error.message : String(error),
    });
    await reportPirate(dir);
    if (!planner && cut?.firstCut) {
      await releaseStudyPlanner(app.pid).catch((failure: Error) => {
        console.error(
          "Check the local planner before retrying.",
          failure.message,
        );
      });
    }
    throw error;
  } finally {
    stop.abort();
    await sampling;
    await app.stop();
  }
  const evaluator = environment.vision;
  const evidence = JSON.parse(
    await readFile(path.join(dir, `${pass}.json`), "utf8"),
  );
  const started = Date.now();
  try {
    if (environment.reviewStartupError)
      throw Error(environment.reviewStartupError);
    if (environment.skipReview) {
      evidence.reviewStatus = "skipped";
      return;
    }
    await runQualification(
      ["qualification/score-pirate.ts", dir, pass],
      planner ? 90000 : 3 * 3600000,
      {
        COMFYUI_URL: backend,
        FILMMAKER_LIBRARY: path.join(dir, "evaluation"),
        FILMMAKER_VISION_MODEL: planner
          ? evaluator?.model
          : process.env.FILMMAKER_VISION_MODEL,
        FILMMAKER_VISION_PORT: planner
          ? String(evaluator?.port)
          : process.env.FILMMAKER_VISION_PORT,
        FILMMAKER_WHISPER_CLI: planner ? "" : process.env.FILMMAKER_WHISPER_CLI,
        FILMMAKER_WHISPER_MODEL: planner
          ? ""
          : process.env.FILMMAKER_WHISPER_MODEL,
      },
    );
    const score = await readFile(path.join(dir, `${pass}-score.json`));
    evidence.scoreSha256 = createHash("sha256").update(score).digest("hex");
    evidence.reviewStatus = "completed";
  } catch (error) {
    evidence.evaluationError = String(error);
    evidence.reviewStatus = "unavailable";
    evidence.warnings.push("Requested review unavailable.");
  } finally {
    await save(dir, `${pass}.json`, {
      ...evidence,
      wallMs: Date.now() - stats.startedAt,
      evaluationMs: environment.skipReview ? 0 : Date.now() - started,
    });
    await reportPirate(dir);
  }
}
