import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import {
  expect,
  test as base,
  type Page,
  type TestInfo,
} from "@playwright/test";
import type { Assessment } from "../server/repair-review.ts";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";
import { readFile, writeFile } from "node:fs/promises";
import { audioPeaks, playFilm } from "./cyclist.ts";
import type { Cut } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";
import { footage, frameNumbers, h3Clip, wanClip } from "./footage.ts";
import { pirateDraft, pirateFinal } from "../qualification/pirate.ts";
import { qualifyLongFilm, scoreLongFilm } from "../qualification/long-films.ts";

const rider = {
  subject: "Cyclist",
  role: "Character",
  details: "Yellow coat and white helmet",
};
const station = {
  subject: "Station",
  role: "Setting",
  details: "Stone platform at dusk",
};
const beats = [
  { action: "enters the station", pictures: [rider, station] },
  { action: "sits on the bench", pictures: [rider] },
].map((b) => ({
  ...b,
  scene: "Platform",
  duration: 10,
  profile: "h3-ref2va@1",
  state: [],
}));

type Request = {
  stage: string;
  beats: ((typeof beats)[number] & {
    references?: { imageId: string; role: string }[];
  })[];
  references: { name: string; id: string; details: string }[];
};

function plan({ stage, beats: group, references }: Request, outline = beats) {
  if (stage === "outline") return { facts: "Cyclist at dusk", beats: outline };
  if (stage === "verify") return { issues: [] };
  return {
    shots: group.map(
      ({ action, duration, profile, scene, references: required }) => {
        const pictures =
          outline.find((b) => b.action === action)?.pictures ?? [];
        return {
          action,
          duration,
          profile,
          scene,
          subjects: "Cyclist",
          sound: "Wind",
          framing: "Wide",
          continuity: "Cut",
          dialogue: "",
          startState: "Dusk",
          endState: "Dusk",
          inputs: null,
          continuation: null,
          id: null,
          prompt: {
            references: pictures.map(({ subject, role }, i) => ({
              imageId:
                required?.[i]?.imageId ??
                references.find((r) => r.name === subject)?.id,
              role,
              description: subject,
              retention: "fully_preserved",
              preserve: "Keep colours",
            })),
            summary: action,
            description: `<Subject 1> ${action}${pictures.length === 2 ? " near <Subject 2>" : ""}`,
            style: "Realism",
            soundscape: "Wind",
            music: "None",
          },
        };
      },
    ),
  };
}

type Services = {
  generator: Awaited<ReturnType<typeof startGenerator>>;
  reply: (request: Request) => unknown;
  planner: string;
};
type Studio = Services & {
  environment: NodeJS.ProcessEnv;
  restart: (beforeStart?: () => void) => Promise<void>;
};
const test = base.extend<{
  services: Services;
  studio: Studio;
}>({
  services: async ({ browserName }, use, info) => {
    const generator = await startGenerator(
      info.outputPath("backend", browserName),
    );
    const planner = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      const context = JSON.parse(JSON.parse(body).messages.at(-1).content);
      const content = JSON.stringify(services.reply(context));
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
    planner.listen(0, "127.0.0.1");
    await once(planner, "listening");
    const addr = planner.address();
    if (!addr || typeof addr === "string") throw Error("No planner");
    const services: Services = {
      generator,
      planner: `http://127.0.0.1:${addr.port}/v1`,
      reply: (request: Request): unknown => plan(request),
    };
    try {
      await use(services);
    } finally {
      await generator.stop();
      planner.close();
    }
  },
  studio: async ({ page, services }, use, info) => {
    const environment: NodeJS.ProcessEnv = {};
    const start = () =>
      startStudio(info.outputPath("library"), services.generator.url, {
        ...environment,
        FILMMAKER_PLANNER_BASE_URL: services.planner,
      });
    let app = await start();
    const studio = Object.assign(services, {
      environment,
      async restart(beforeStart?: () => void) {
        const query = new URL(page.url()).search;
        await app.stop();
        beforeStart?.();
        app = await start();
        await page.goto(app.url + query);
      },
    });
    try {
      await page.goto(app.url);
      await page.getByLabel("Project name").fill("Arrival");
      await page.getByRole("button", { name: "Create project" }).click();
      await use(studio);
    } finally {
      services.generator.release();
      await app.stop();
    }
  },
});

test("Automatic explains missing evidence and rejects client qualification before planning", async ({
  page,
  studio,
}) => {
  await page.getByRole("button", { name: "Brief", exact: true }).click();
  await expect(
    page
      .getByLabel("First cut mode")
      .getByRole("option", { name: "Automatic" }),
  ).toBeDisabled();
  await expect(
    page.getByText(/Automatic unavailable.*cost.*human.*picture.*sound/i),
  ).toBeVisible();
  const project = new URL(
    `/api/projects/${new URL(page.url()).searchParams.get("project")}`,
    page.url(),
  );
  const board = await (await page.request.get(`${project}/storyboard`)).json();
  const response = await page.request.post(`${project}/films`, {
    data: {
      ...board,
      brief: { ...board.brief, scenario: "A cyclist arrives." },
      action: "first-cut",
      automatic: true,
      qualified: true,
      filmPreset: "wide-large",
    },
  });
  expect(response.ok()).toBeFalsy();
  expect(await response.text()).toMatch(/Automatic unavailable/);
  expect(studio.generator.submissions).toHaveLength(0);
});

test("Automatic requires the recorded profile, size, rate and calibrated evaluator", async ({
  page,
  studio,
}) => {
  await page.waitForURL(/project=/);
  const choice = page
    .getByLabel("First cut mode")
    .getByRole("option", { name: "Automatic" });
  for (const invalid of [
    "critical",
    "human",
    "cost",
    "slower",
    "feasibility",
    "evaluator",
    "",
  ]) {
    Object.assign(studio.environment, {
      NODE_OPTIONS: "--import ./tests/automatic-fixture.ts",
      INVALID: invalid,
    });
    await studio.restart();
    await page.getByRole("button", { name: "Brief", exact: true }).click();
    if (invalid) {
      await expect(choice).toBeDisabled();
      await expect(page.getByText(/Automatic unavailable/i)).toBeVisible();
    }
  }
  await expect(choice).toBeEnabled();
  await page.getByLabel("First cut mode").selectOption("automatic");
  await page.getByText("Film format", { exact: true }).click();
  await page.getByLabel("Film frame rate").fill("30");
  await expect(choice).toBeDisabled();
  await expect(page.getByText(/Automatic unavailable.*24 fps/)).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(0);
});

const passed = {
  status: "pass",
  reason: "Picture, speech and joins agree",
} as const;
async function startAutomatic(
  page: Page,
  studio: Studio,
  info: TestInfo,
  draft: Assessment[],
  final: Assessment[],
  limit = 6,
) {
  test.setTimeout(300000);
  await page.waitForURL(/project=/);
  Object.assign(studio.environment, {
    NODE_OPTIONS: "--import ./tests/automatic-fixture.ts",
    REVIEWS: JSON.stringify({ draft, final }),
  });
  await studio.restart();
  const small = await h3Clip(info.outputPath("draft.mp4"), "512x288", "blue");
  const large = await h3Clip(info.outputPath("final.mp4"), "1024x576", "red");
  const repairs = draft.filter((d) => d.status === "performance").length;
  for (let n = 3; n <= 7 + repairs; n++)
    studio.generator.outputOverrides.set(n, n <= 4 + repairs ? small : large);
  await page.getByRole("button", { name: "Brief", exact: true }).click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits on the bench.");
  await page.getByLabel("First cut mode").selectOption("automatic");
  await expect(page.getByLabel("Extra video render limit")).toBeVisible();
  await page.getByLabel("Extra video render limit").fill(String(limit));
  await page.getByRole("button", { name: "Make first cut" }).click();
}

test("Automatic checks both passes and publishes one verified final with the selected draft seeds", async ({
  page,
  studio,
}, info) => {
  await startAutomatic(
    page,
    studio,
    info,
    [passed],
    [{ ...passed, reason: "Final sound and movement match" }],
  );
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    /Final · Film complete/,
    { timeout: 90000 },
  );
  await page.getByRole("button", { name: "Review cut", exact: true }).click();
  await expect(page.getByLabel("Draft player")).toBeVisible();
  await expect(page.getByLabel("Film player")).toBeVisible();
  await expect(page.getByLabel("Cut repairs")).toContainText(
    "Final sound and movement match",
  );
  const url = await page
    .getByRole("link", { name: "Download film" })
    .getAttribute("href");
  const video = await page.request.get(new URL(String(url), page.url()).href);
  expect(frameNumbers(await video.body())).toHaveLength(480);
  const { submissions } = studio.generator;
  expect(submissions).toHaveLength(6);
  for (const n of [2, 3]) {
    expect(submissions[n + 2]["129"]).toEqual(submissions[n]["129"]);
    expect(submissions[n + 2]["136"].inputs).toMatchObject({
      width: 1024,
      height: 576,
      prompt: submissions[n]["136"].inputs.prompt,
    });
  }
});

function projectUrl(page: Page) {
  return new URL(
    `/api/projects/${new URL(page.url()).searchParams.get("project")}`,
    page.url(),
  ).href;
}
test("Automatic resumes exactly once after restart at final preflight", async ({
  page,
  studio,
}, info) => {
  const { generator } = studio;
  generator.faults.holdInventoryAfter = 4;
  await startAutomatic(page, studio, info, [passed], [passed]);
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    "Checking final workflow",
    { timeout: 60000 },
  );
  const endpoint = `${projectUrl(page)}/films`;
  const { current } = await (await page.request.get(endpoint)).json();
  const replay = {
    action: "promote",
    cutId: current.id,
    jobId: current.id,
    revision: current.board.revision,
  };
  expect(
    (await page.request.post(endpoint, { data: replay })).ok(),
  ).toBeFalsy();
  await studio.restart(() => generator.release());
  await page
    .getByRole("button", { name: "Review & export", exact: true })
    .click();
  await expect(page.getByLabel("Draft player")).toBeVisible();
  await expect(page.getByLabel("Film player")).toBeVisible({ timeout: 60000 });
  expect(
    (
      await page.request.post(`${projectUrl(page)}/films`, { data: replay })
    ).ok(),
  ).toBeFalsy();
  expect(generator.submissions).toHaveLength(6);
});
const direction: Assessment = {
  status: "performance",
  shot: 1,
  reason: "Cyclist exits instead of entering",
  alternatives: [],
};
test("Automatic charges the fresh draft seed, then holds a divergent final for a decision when the budget is exhausted", async ({
  page,
  studio,
}, info) => {
  await startAutomatic(page, studio, info, [direction, passed], [direction], 1);
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    /Final · Needs attention/,
    { timeout: 90000 },
  );
  const { submissions } = studio.generator;
  expect(submissions).toHaveLength(7);
  expect(submissions[4]["129"]).not.toEqual(submissions[2]["129"]);
  expect(submissions[5]["129"]).toEqual(submissions[4]["129"]);
  await studio.restart();
  await page
    .getByRole("button", { name: "Review & export", exact: true })
    .click();
  const repairs = page.getByLabel("Cut repairs");
  await expect(repairs).toContainText(
    /Cyclist exits.*budget exhausted.*0 of 1 renders left.*Fresh seed/i,
  );
  await expect(page.getByLabel("Draft player")).toBeVisible();
  await expect(page.getByRole("link", { name: "Download film" })).toHaveCount(
    0,
  );
  const endpoint = `${projectUrl(page)}/films`;
  const { latest } = await (await page.request.get(endpoint)).json();
  expect(
    (
      await page.request.get(
        new URL(`/api/films/${latest.id}/media`, page.url()).href,
      )
    ).status(),
  ).toBe(404);
  await expect(page.getByLabel("Final preview")).toBeVisible();
  await page.getByRole("button", { name: "Accept reviewed final" }).click();
  await expect(page.getByRole("link", { name: "Download film" })).toBeVisible();
  expect(submissions).toHaveLength(7);
});

test("Automatic does not promote stale approval after a concurrent storyboard edit", async ({
  page,
  studio,
}, info) => {
  studio.generator.faults.holdInventoryAfter = 4;
  await startAutomatic(page, studio, info, [passed], [passed]);
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    "Checking final workflow",
    { timeout: 60000 },
  );
  const boardUrl = `${projectUrl(page)}/storyboard`;
  const board = await (await page.request.get(boardUrl)).json();
  board.shots[0].prompt += " New framing.";
  expect(
    (await page.request.post(boardUrl, { data: board })).ok(),
  ).toBeTruthy();
  studio.generator.release();
  await page
    .getByRole("button", { name: "Review & export", exact: true })
    .click();
  await expect(page.getByLabel("Cut repairs")).toContainText(
    /Needs attention.*draft changed/i,
  );
  await expect(page.getByLabel("Draft player")).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(4);
});

test("Automatic can stop at the checked draft before final submission and stays cancelled after restart", async ({
  page,
  studio,
}, info) => {
  const { generator } = studio;
  generator.faults.holdInventoryAfter = 4;
  await startAutomatic(page, studio, info, [passed], [passed]);
  const job = page.getByLabel("Film job", { exact: true });
  await expect(job).toContainText("Checking final workflow", {
    timeout: 60000,
  });
  page.once("dialog", (dialog) => dialog.accept());
  await job.getByRole("button", { name: "Cancel automatic final" }).click();
  await expect(job).toContainText("Automatic final cancelled");
  await studio.restart(() => generator.release());
  await page
    .getByRole("button", { name: "Review & export", exact: true })
    .click();
  await expect(page.getByLabel("Draft player")).toBeVisible();
  await expect(page.getByLabel("Cut repairs")).toContainText(
    "Automatic final cancelled",
  );
  await expect(
    page.getByRole("button", { name: "Render final", exact: true }),
  ).toBeEnabled();
  expect(generator.submissions).toHaveLength(4);
});

test("Automatic shows measured resource use and stops before promoting an uncertain draft", async ({
  page,
  studio,
}, info) => {
  await startAutomatic(
    page,
    studio,
    info,
    [{ status: "uncertain", reason: "Unable to verify the spoken line" }],
    [passed],
  );
  const job = page.getByLabel("Film job", { exact: true });
  await expect(job).toContainText("Draft · Needs attention", {
    timeout: 60000,
  });
  await expect(job).toContainText(/Peak VRAM.*6 KiB/);
  await expect(job).toContainText(/6 of 6 renders left/);
  await page.getByRole("button", { name: "Review cut", exact: true }).click();
  await expect(page.getByLabel("Cut repairs")).toContainText(
    "Unable to verify the spoken line",
  );
  await expect(page.getByLabel("Draft preview")).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(4);
});
test("Automatic refuses an unqualified draft resolution even if the MP4 decodes", async ({
  page,
  studio,
}, info) => {
  studio.generator.faults.holdMedia = true;
  await startAutomatic(page, studio, info, [passed], [passed]);
  studio.generator.outputOverrides.set(3, footage("red", 10, true));
  studio.generator.release();
  const job = page.getByLabel("Film job", { exact: true });
  await expect(job).toContainText(/(Needs attention|Film complete)/, {
    timeout: 60000,
  });
  await expect(job).toContainText(/Shot 1.*512 × 288/);
  expect(studio.generator.submissions).toHaveLength(4);
});
async function mockDraft(generator: Services["generator"], size = "512x288") {
  for (const [index, color] of ["red", "blue"].entries())
    generator.outputOverrides.set(
      3 + index,
      await h3Clip(test.info().outputPath(`${color}.mp4`), size, color),
    );
}

function piratePlan(request: Request) {
  const captain = {
    subject: "Captain",
    role: "Character",
    details: "Pirate in blue",
  };
  const sea = {
    subject: "Sea",
    role: "Setting",
    details: "Ship on the horizon",
  };
  const outline = [
    {
      ...beats[0],
      scene: "Wheel",
      action: "spots a sail and extends a brass telescope",
      pictures: [captain],
    },
    {
      ...beats[1],
      scene: "Horizon",
      action: "sees another ship",
      pictures: [sea],
    },
  ];
  return plan(request, outline);
}

test("pirate qualification records reference failure without approving a final", async ({
  services,
}, info) => {
  services.reply = piratePlan;
  const { generator, planner } = services;
  generator.faults.rejectSetting = true;
  await expect(
    pirateDraft(info.outputPath("run"), {
      backend: generator.url,
      planner,
      filmTimeoutMs: 45000,
    }),
  ).rejects.toThrow(/Setting generation failed/);
  const report = JSON.parse(
    await readFile(info.outputPath("run", "draft.json"), "utf8"),
  );
  expect(report).toMatchObject({
    status: "failed",
    generatedSeconds: 0,
    deliveredSeconds: 0,
    interventions: 0,
    videoRenders: 0,
    cut: { status: "failed" },
  });
  expect(report.error).toContain("Setting generation failed");
  expect(generator.submissions).toHaveLength(1);
});

test("pirate qualification rejects scaled draft sources before approval", async ({
  services,
}, info) => {
  services.reply = piratePlan;
  const { generator, planner } = services;
  const small = await h3Clip(info.outputPath("wrong.mp4"), "256x144", "blue");
  for (const n of [3, 4]) generator.outputOverrides.set(n, small);
  await expect(
    pirateDraft(info.outputPath("run"), {
      backend: generator.url,
      planner,
      filmTimeoutMs: 45000,
    }),
  ).rejects.toThrow(/Shot 1.*512 × 288.*256 × 144/);
  expect(generator.submissions).toHaveLength(4);
});

test("pirate timeout retains the last accepted render and measured seconds", async ({
  services,
}, info) => {
  services.reply = piratePlan;
  const { generator, planner } = services;
  await mockDraft(generator);
  generator.faults.holdHistory = 4;
  try {
    await expect(
      pirateDraft(info.outputPath("run"), {
        backend: generator.url,
        planner,
        filmTimeoutMs: 8000,
      }),
    ).rejects.toThrow(/timed out/);
    const report = JSON.parse(
      await readFile(info.outputPath("run", "draft.json"), "utf8"),
    );
    expect(report).toMatchObject({
      status: "failed",
      videoRenders: 2,
      generatedSeconds: 10.125,
      costIncomplete: true,
      cut: { status: "rendering" },
    });
    expect(report.takes).toContainEqual(
      expect.objectContaining({
        submission: expect.objectContaining({ promptId: "4" }),
      }),
    );
  } finally {
    generator.release();
  }
});

test("pirate qualification flags a silent soundtrack before approval", async ({
  services,
}, info) => {
  services.reply = piratePlan;
  const { generator, planner } = services;
  const silent = await h3Clip(
    info.outputPath("s.mp4"),
    "512x288",
    "blue",
    true,
  );
  for (const n of [3, 4]) generator.outputOverrides.set(n, silent);
  await expect(
    pirateDraft(info.outputPath("run"), {
      backend: generator.url,
      planner,
      filmTimeoutMs: 45000,
    }),
  ).rejects.toThrow(/silent soundtrack/);
  expect(generator.submissions).toHaveLength(4);
});

test("pirate qualification stops with local evidence for human review", async ({
  services,
}, info) => {
  test.setTimeout(300000);
  services.reply = piratePlan;
  const { generator, planner } = services;
  const draft = await h3Clip(info.outputPath("d.mp4"), "512x288", "blue");
  for (const n of [3, 4]) generator.outputOverrides.set(n, draft);
  const dir = info.outputPath("run");
  const environment = { backend: generator.url, planner, filmTimeoutMs: 45000 };
  await pirateDraft(dir, environment);
  expect(generator.submissions).toHaveLength(4);
  const load = async (file: string) =>
    JSON.parse(await readFile(info.outputPath("run", file), "utf8"));
  const run = await load("draft.json");
  expect(run).toMatchObject({
    status: "awaiting review",
    generatedSeconds: 20.25,
    deliveredSeconds: 20,
    interventions: 0,
    peakVramBytes: 6144,
    media: {
      width: 512,
      height: 288,
      frames: 480,
      fps: 24,
      streams: ["video", "audio"],
    },
  });
  expect(frameNumbers(info.outputPath("run", "draft.mp4"))).toHaveLength(480);
  const review = await load("draft-review.json");
  expect(review).toMatchObject({
    approveFinal: false,
    cutId: run.cut.id,
    sha256: run.sha256,
  });
  const promote = () => pirateFinal(dir, environment);
  await expect(promote()).rejects.toThrow(/approval/);
  const saveReview = (sha256: string) =>
    writeFile(
      info.outputPath("run", "draft-review.json"),
      JSON.stringify({
        ...review,
        sha256,
        approveFinal: true,
        watchedWithSound: true,
        recognisableCaptain: "pass",
        spotsSailAtWheel: "pass",
        extendsBeforeLooking: "pass",
        secondShipReveal: "pass",
        sound: "pass",
        observations: "Fixture approval at 12 s",
        reviewSeconds: 24,
      }),
    );
  await saveReview("different movie");
  await expect(promote()).rejects.toThrow(/approval/);
  expect(generator.submissions).toHaveLength(4);
  const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "red");
  for (const n of [5, 6]) generator.outputOverrides.set(n, final);
  await saveReview(run.sha256);
  await expect(
    pirateFinal(dir, { backend: generator.url, filmTimeoutMs: 45000 }),
  ).rejects.toThrow(/managed Qwen4/);
  expect(generator.submissions).toHaveLength(4);
  generator.faults.holdHistory = 6;
  try {
    await expect(
      pirateFinal(dir, { ...environment, filmTimeoutMs: 8000 }),
    ).rejects.toThrow(/timed out/);
    expect(await load("final.json")).toMatchObject({
      status: "failed",
      videoRenders: 2,
      generatedSeconds: 10.125,
      costIncomplete: true,
    });
  } finally {
    generator.release();
  }
  await promote();
  const finished = await load("final.json");
  expect(finished).toMatchObject({
    status: "awaiting review",
    interventions: 1,
    generatedSeconds: 20.25,
    deliveredSeconds: 20,
    cut: { approvedDraftId: run.cut.id },
    media: { width: 1024, height: 576, frames: 480 },
  });
  expect(frameNumbers(info.outputPath("run", "final.mp4"))).toHaveLength(480);
  for (const entry of finished.submissions) {
    const approved = run.submissions.find(
      (s: { id: string }) => s.id === entry.draftTakeId,
    );
    expect(entry.seed).toBe(approved.seed);
    expect(entry.referenceHashes).toEqual(approved.referenceHashes);
    expect(entry.referenceHashes).toHaveLength(1);
  }
  await expect(promote()).rejects.toThrow(/already/);
  expect(generator.submissions).toHaveLength(6);
});

test("Make first cut renders the pirate draft after the filmmaker closes the browser", async ({
  page,
  studio,
}) => {
  studio.reply = piratePlan;
  const { generator } = studio;
  generator.faults.holdFirst = true;
  await mockDraft(generator);
  const scenario =
    "A 20-second film. A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.";
  await page.getByRole("button", { name: "Brief", exact: true }).click();
  const url = page.url();
  await page.getByLabel("Scenario").fill(scenario);
  await expect(page.getByText(/Guided target.*20 s.*scenario/)).toBeVisible();
  const summary = page.getByLabel("First cut settings");
  await expect(summary).toContainText(
    /Draft 512 × 288.*Final 1024 × 576.*24 fps/,
  );
  const context = page.context();
  await expect(page.getByLabel("First cut mode")).toHaveValue("draft");
  try {
    await page.getByRole("button", { name: "Make first cut" }).click();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      /Planning|Preparing references/,
    );
    await page.close();
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
  } finally {
    generator.releaseFirst();
  }
  await expect
    .poll(() => generator.submissions.length, { timeout: 60000 })
    .toBe(4);
  const reopened = await context.newPage();
  await reopened.goto(url);
  await expect(
    reopened.getByText("Character · Captain", { exact: true }),
  ).toBeVisible();
  await expect(reopened.getByText("Total cut length · 20 s")).toBeVisible();
  await reopened.getByRole("button", { name: "Review & export" }).click();
  const player = reopened.getByLabel("Draft player");
  await expect(player).toBeVisible({ timeout: 60000 });
  const src = await player.evaluate(async (v: HTMLVideoElement) => {
    await v.play();
    return v.currentSrc;
  });
  const mp4 = await reopened.request.get(src);
  expect(
    Math.abs(frameNumbers(await mp4.body()).length - 480),
  ).toBeLessThanOrEqual(1);
  expect(generator.submissions).toHaveLength(4);
  await expect(
    reopened.getByRole("button", { name: "Render final" }),
  ).toBeEnabled();
  const shots = generator.submissions.slice(2).map((g) => g["136"].inputs);
  expect(shots[0].prompt).toContain("extends a brass telescope");
  expect(shots[1].prompt).toContain("sees another ship");
  for (const shot of shots)
    expect(shot).toMatchObject({ width: 512, height: 288 });
});

test("Make first cut waits for review and promotes the saved draft after restart", async ({
  page,
  studio,
}, info) => {
  test.setTimeout(300000);
  const { generator } = studio;
  const draft = await h3Clip(info.outputPath("draft.mp4"), "512x288", "blue");
  const final = await h3Clip(info.outputPath("final.mp4"), "1024x576", "red");
  for (const n of [3, 4]) generator.outputOverrides.set(n, draft);
  for (const n of [5, 6]) generator.outputOverrides.set(n, final);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Brief").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits on the bench.");
  await page
    .getByLabel("First cut mode")
    .selectOption({ label: "Draft and review" });
  await button("Make first cut").click();
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    "Ready for review",
    { timeout: 60000 },
  );
  const job = page.getByLabel("Film job", { exact: true });
  await expect(job).toContainText(/Elapsed.*Peak VRAM · 6 KiB/);
  await studio.restart();
  await button("Review & export").click();
  await expect(page.getByLabel("Draft player")).toBeVisible();
  expect(generator.submissions).toHaveLength(4);
  generator.faults.freeVram = 4096;
  await button("Render final").click();
  const film = page.getByLabel("Film player");
  await expect(film).toBeVisible({ timeout: 60000 });
  const src = await film.evaluate(async (v: HTMLVideoElement) => {
    await v.play();
    return v.currentSrc;
  });
  const mp4 = await page.request.get(src);
  expect(frameNumbers(await mp4.body())).toHaveLength(480);
  expect(generator.submissions).toHaveLength(6);
  for (const i of [2, 3]) {
    const shot = generator.submissions[i];
    const result = generator.submissions[i + 2];
    expect(result["129"]).toEqual(shot["129"]);
    expect(result["136"].inputs).toMatchObject({
      prompt: shot["136"].inputs.prompt,
      width: 1024,
      height: 576,
    });
  }
  await expect(page.getByLabel("Draft player")).toBeVisible();
  await button("Generate").click();
  await expect(job).toContainText(/Elapsed.*Peak VRAM · 4 KiB/);
  await button("Job details").click();
  await expect(page.getByRole("dialog")).toContainText(
    /Draft · \d\d:\d\d:\d\d · Peak VRAM 6 KiB/,
  );
});

test("mixed cyclist first cut retries the failed final source and opens on its displayed frame", async ({
  page,
  studio,
}, info) => {
  test.setTimeout(300000);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const opening = {
    ...rider,
    role: "Opening image",
    subject: "Station exterior",
  };
  const outline = [
    {
      ...beats[0],
      duration: 5,
      action: "Cyclist brakes",
      profile: "wan-opening@1",
      pictures: [opening],
    },
    {
      ...beats[0],
      duration: 5,
      action: "Cyclist dismounts",
      profile: "wan-opening@1",
      pictures: [],
      continuePrevious: true,
    },
    beats[1],
  ];
  studio.reply = (request) => {
    const result = plan(request, outline);
    if (!result.shots) return result;
    return {
      shots: result.shots.map((shot, i) =>
        shot.profile === "wan-opening@1"
          ? {
              ...shot,
              prompt: shot.action,
              inputs: { references: request.beats[i].references },
            }
          : shot,
      ),
    };
  };
  const { generator } = studio;
  const { submissions, outputOverrides } = generator;
  outputOverrides.set(
    3,
    await wanClip(info.outputPath("draft.mp4"), "512:288"),
  );
  outputOverrides.set(
    5,
    await h3Clip(info.outputPath("d.mp4"), "512x288", "blue"),
  );
  generator.faults.rejectSubmission = 6;
  outputOverrides.set(
    7,
    await h3Clip(info.outputPath("final.mp4"), "1024x576", "blue"),
  );
  outputOverrides.set(
    8,
    await wanClip(info.outputPath("approach.mp4"), "1024:576"),
  );
  await page.getByLabel("Project workflow").selectOption("");
  await button("Brief").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist brakes, dismounts and sits on a bench.");
  await page.getByText("Film format", { exact: true }).click();
  await page.getByLabel("Film frame rate").fill("24");
  const mode = page.getByLabel("First cut mode");
  await expect(mode).toBeVisible();
  await mode.selectOption({ label: "Draft and review" });
  await button("Make first cut").click();
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    "Ready for review",
    { timeout: 60000 },
  );
  await button("Review cut").click();
  const endpoint = new URL(
    `/api/projects/${new URL(page.url()).searchParams.get("project")}`,
    page.url(),
  );
  const state = async (): Promise<{ current: Cut; latest: Cut }> =>
    (await page.request.get(`${endpoint}/films`)).json();
  const draft = (await state()).current;
  expect(draft.target).toEqual({ width: 1024, height: 576, fps: 24 });
  expect(submissions).toHaveLength(5);
  await button("Render final").click();
  await button("Generate").click();
  await expect(button("Retry final")).toBeEnabled({ timeout: 60000 });
  const failed = (await state()).latest;
  expect(submissions).toHaveLength(7);
  expect(submissions[6]["136"]).toBeDefined();
  await button("Retry final").click();
  await button("Review cut").click({ timeout: 60000 });
  const film = page.getByLabel("Film player");
  await expect(film).toBeVisible();
  await expect
    .poll(() =>
      film.evaluate((v: HTMLVideoElement) => [
        v.videoWidth,
        v.videoHeight,
        v.duration,
      ]),
    )
    .toEqual([1024, 576, 20]);
  const [start, middle, end] = await audioPeaks(page);
  expect(start).toBeLessThan(0.001);
  expect(middle).toBeLessThan(0.001);
  expect(end).toBeGreaterThan(0.05);
  const { current } = await state();
  expect(current.takeIds[2]).toBe(failed.takeIds[2]);
  expect(current.approvedDraftId).toBe(draft.id);
  const takes: Take[] = await (
    await page.request.get(`${endpoint}/takes`)
  ).json();
  const selected = current.takeIds.map((id) => takes.find((t) => t.id === id));
  expect(selected.map((t) => t?.draftTakeId)).toEqual(draft.takeIds);
  expect(selected[1]?.continuation).toMatchObject({
    takeId: current.takeIds[0],
    frame: 79,
  });
  expect(selected[2]?.continuation).toBeUndefined();
  expect(submissions).toHaveLength(9);
  expect(submissions[7]["10"]).toEqual(submissions[2]["10"]);
  expect(submissions[8]["10"]).toEqual(submissions[3]["10"]);
  expect(submissions[6]["129"]).toEqual(submissions[4]["129"]);
  expect(submissions[7]["15"]).toEqual(submissions[2]["15"]);
  expect(submissions[6]["137"]).toEqual(submissions[4]["137"]);
  const png = generator.inputs.get(String(submissions[8]["15"].inputs.image));
  expect(frameNumbers(png ?? Buffer.alloc(0))).toEqual([79]);
  const downloaded = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download film" }).click();
  const file = info.outputPath("cyclist.mp4");
  await (await downloaded).saveAs(file);
  const frames = frameNumbers(file);
  expect(frames).toHaveLength(480);
  expect(frames.slice(117, 121)).toEqual([78, 78, 79, 79]);
});

test("Make first cut keeps the brief, output and completed references when the next image fails", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  generator.faults.rejectSetting = true;
  const scenario = "A cyclist enters the station and sits on the bench.";
  await button("Brief").click();
  await page.getByLabel("Scenario").fill(scenario);
  await page.getByText("Film format", { exact: true }).click();
  await page.getByLabel("Aspect ratio").selectOption("portrait");
  await page.getByLabel("Film frame rate").fill("16");
  await expect(page.getByLabel("First cut settings")).toContainText(
    /Draft 288 × 512.*Final 576 × 1024.*16 fps/,
  );
  await button("Make first cut").click();
  const job = page.getByLabel("Film job", { exact: true });
  await expect(job).toContainText(
    /Preparing references.*Setting generation failed.*Brief.*Make first cut/s,
    { timeout: 30000 },
  );
  await button("Storyboard").click();
  await button("Open library").click();
  await expect(button("Cyclist")).toBeVisible();
  await studio.restart();
  await button("Generate").click();
  await expect(job).toContainText(/Setting generation failed/);
  await button("Brief").click();
  await expect(page.getByLabel("Scenario")).toHaveValue(scenario);
  await expect(page.getByLabel("First cut settings")).toContainText(
    /Draft 288 × 512.*Final 576 × 1024.*16 fps/,
  );
  generator.faults.rejectSetting = false;
  await mockDraft(generator, "288x512");
  studio.reply = (request) =>
    request.stage === "outline" ? {} : plan(request);
  await button("Make first cut").click();
  await expect(button("Review cut")).toBeVisible({ timeout: 60000 });
  expect(generator.submissions).toHaveLength(4);
  expect(generator.submissions[1]["5"].inputs.text).toContain(station.details);
  await button("Storyboard").click();
  await expect(
    page.getByText("Setting · Station", { exact: true }),
  ).toBeVisible();
});

test("Make first cut stops for a concurrent locked storyboard without submitting video", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.holdFirst = true;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Brief").click();
  await page.getByLabel("Scenario").fill("A cyclist arrives.");
  try {
    await button("Make first cut").click();
    const other = await page.context().newPage();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      "Preparing references",
      { timeout: 30000 },
    );
    await other.goto(page.url());
    const edit = (name: string) =>
      other.getByRole("button", { name, exact: true });
    await edit("Add first shot").click();
    await other
      .getByLabel("Render prompt", { exact: true })
      .fill("Keep my opening.");
    await edit("Lock shot").click();
    await edit("Save storyboard").click();
    await expect(other.getByLabel("Storyboard status")).toContainText(
      "Saved revision 2",
    );
    await other.close();
  } finally {
    generator.releaseFirst();
  }
  const alert = page.getByLabel("Film job", { exact: true }).getByRole("alert");
  await expect(alert).toContainText(/storyboard changed.*Reload/i, {
    timeout: 30000,
  });
  await expect(alert).not.toContainText("Make first cut");
  await page.reload();
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    "Keep my opening.",
  );
  await expect(button("Unlock shot")).toBeVisible();
  await button("Brief").click();
  await expect(button("Make first cut")).toHaveCount(0);
  expect(generator.submissions.every((graph) => !!graph["113"])).toBe(true);
});

test("Make first cut recovers the accepted reference after a studio restart without replanning", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.holdFirst = true;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const scenario = "A cyclist enters a station.";
  await mockDraft(generator);
  await button("Brief").click();
  await page.getByLabel("Scenario").fill(scenario);
  try {
    await button("Make first cut").click();
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    studio.reply = (request) =>
      request.stage === "outline" ? {} : plan(request);
    await studio.restart();
    await button("Generate").click();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      /Preparing references/,
    );
    generator.releaseFirst();
    await button("Review cut").click({ timeout: 30000 });
    await expect(page.getByLabel("Draft player")).toBeVisible();
    expect(generator.submissions).toHaveLength(4);
    expect(generator.submissions[1]["5"].inputs.text).toContain(
      station.details,
    );
  } finally {
    generator.releaseFirst();
  }
});

test("an interrupted legacy reference batch requires review before retry", async ({
  page,
  studio,
}, info) => {
  const { generator } = studio;
  generator.faults.holdFirst = true;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Brief").click();
  await page.getByLabel("Scenario").fill("A cyclist enters a station.");
  try {
    await button("Make first cut").click();
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    await studio.restart(() => {
      // Older studios persisted only the stage while ComfyUI processed an image.
      const db = new DatabaseSync(info.outputPath("library", "library.sqlite"));
      try {
        db.exec(`UPDATE cuts SET record=json_remove(record,
          '$.firstCut.reference', '$.firstCut.references')`);
      } finally {
        db.close();
      }
    });
    await button("Generate").click();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      "Check ComfyUI for unfinished work",
    );
    expect(generator.submissions).toHaveLength(1);
  } finally {
    generator.releaseFirst();
  }
});

test("a lost reference submission can only recheck the original job after restart", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.dropResponse = true;
  await mockDraft(generator);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Brief").click();
  await page.getByLabel("Scenario").fill("A cyclist enters a station.");
  await button("Make first cut").click();
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    "No matching job",
    { timeout: 30000 },
  );
  await studio.restart();
  await button("Brief").click();
  await expect(button("Make first cut")).toBeDisabled();
  const url = new URL(page.url());
  const endpoint = `${url.origin}/api/projects/${url.searchParams.get("project")}`;
  const duplicate = await page.request.post(
    `${endpoint}/storyboard/references`,
    {
      data: { Character: rider.details, Setting: station.details },
    },
  );
  expect(duplicate.ok()).toBeFalsy();
  expect(await duplicate.text()).toContain("Recheck");
  await button("Generate").click();
  expect(generator.submissions).toHaveLength(1);
  generator.faults.dropResponse = false;
  generator.faults.revealHistory = true;
  await button("Recheck reference").click();
  await button("Review cut").click({ timeout: 60000 });
  await expect(page.getByLabel("Draft player")).toBeVisible();
  expect(generator.submissions).toHaveLength(4);
});

test("pause finishes only the active reference and resumes after restart", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.holdFirst = true;
  await mockDraft(generator);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const job = page.getByLabel("Film job", { exact: true });
  await button("Brief").click();
  await page.getByLabel("Scenario").fill("A cyclist enters a station.");
  await button("Make first cut").click();
  try {
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    await expect(button("Pause after active task")).toBeEnabled();
    await button("Pause after active task").click();
    await expect(job).toContainText("Pausing");
    await studio.restart();
    await button("Generate").click();
    await expect(job).toContainText("Pausing");
  } finally {
    generator.releaseFirst();
  }
  await expect(job).toContainText("Paused", { timeout: 30000 });
  await studio.restart();
  await button("Generate").click();
  await expect(job).toContainText("Paused");
  await expect(job).toContainText("1 of 2 references ready");
  expect(generator.submissions).toHaveLength(1);
  await button("Resume film").click();
  await button("Review cut").click({ timeout: 60000 });
  await expect(page.getByLabel("Draft player")).toBeVisible();
  expect(generator.submissions).toHaveLength(4);
});

test("cancel during a reference survives restart and keeps only the active image", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.holdFirst = true;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const job = page.getByLabel("Film job", { exact: true });
  await button("Brief").click();
  await page.getByLabel("Scenario").fill("A cyclist enters a station.");
  await button("Make first cut").click();
  try {
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    await expect(button("Cancel preparation")).toBeEnabled();
    page.once("dialog", (dialog) => dialog.accept());
    await button("Cancel preparation").click();
    await expect(job).toContainText("Cancelling");
    await studio.restart();
    await button("Generate").click();
    await expect(job).toContainText("Cancelling");
  } finally {
    generator.releaseFirst();
  }
  await expect(job).toContainText("Film cancelled", { timeout: 30000 });
  await studio.restart();
  await button("Generate").click();
  await expect(job).toContainText("Film cancelled");
  await expect(button("Resume film")).toHaveCount(0);
  await button("Storyboard").click();
  await button("Open library").click();
  await expect(button("Cyclist")).toBeVisible();
  expect(generator.submissions).toHaveLength(1);
});

test("stop an impossible H3 assignment before spending time generating images", async ({
  page,
  studio,
}) => {
  const outline = [
    beats[0],
    { ...beats[1], pictures: [rider, { ...rider, subject: "Porter" }] },
  ];
  studio.reply = (req) => plan(req, outline);
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByLabel("Scenario").fill("The cyclist meets the porter.");
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Shot 2.*Character.*Setting/i }),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(0);
});

test("reject a prompt that quietly assigns a different picture", async ({
  page,
  studio,
}) => {
  studio.reply = (req) => {
    const reply = plan(req);
    if (reply.shots) reply.shots[1].prompt.references[0].imageId = "ref2";
    return reply;
  };
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits down.");
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Shot 2.*Character.*Cyclist/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Apply proposal" }),
  ).toHaveCount(0);
  expect(studio.generator.submissions).toHaveLength(2);
});

test("a Wan opening still starts a continuous move across prompt groups", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("Project workflow").selectOption("wan-opening@1");
  const opening = {
    subject: "Station entrance",
    role: "Opening image",
    details: "Cyclist in yellow stands in the doorway.",
  };
  const outline = [
    "enters the station",
    "crosses the hall",
    "reaches the gate",
    "opens it",
  ].map((action, i) => ({
    ...beats[0],
    action,
    duration: 5,
    profile: "wan-opening@1",
    pictures: i === 0 ? [opening] : [],
    continuePrevious: i > 0,
  }));
  studio.reply = (req) => {
    const result = plan(req, outline);
    if (!result.shots) return result;
    return {
      shots: result.shots.map((s, i) => ({
        ...s,
        prompt: s.action,
        inputs: { references: req.beats[i].references },
      })),
    };
  };
  await button("Plan from a brief").click();
  await page
    .getByLabel("Scenario")
    .fill("Follow a cyclist through the station in one unbroken move.");
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await expect(button("Apply proposal")).toBeVisible();
  await button("Apply proposal").click();
  await expect(
    page.getByText("Opening image · Station entrance", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /4\. Platform · opens it/ }).click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Transition", exact: true }),
  ).toHaveValue("continue");
  await expect(
    page
      .getByRole("combobox", { name: "Source shot", exact: true })
      .locator("option:checked"),
  ).toHaveText(/3\. Platform · reaches the gate/);
  await expect(
    page.getByRole("combobox", { name: "Source frame", exact: true }),
  ).toHaveValue("cut-end");
  expect(studio.generator.submissions).toHaveLength(1);
  await page.getByRole("button", { name: /1\. Platform · enters/ }).click();
  await button("Open library").click();
  await expect(page.getByLabel("Reference category")).toHaveValue(
    "Opening image",
  );
  await page
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/approach.jpg");
  await expect(page.getByLabel("Reference name")).toHaveValue("approach.jpg");
  await button("Use as opening image").click();
  await expect(
    page.getByText("Opening image · approach.jpg", { exact: true }),
  ).toBeVisible();
  await button("Brief").click();
  await button("Plan timed beats").click();
  await expect(button("Apply proposal")).toBeVisible();
  await button("Apply proposal").click();
  await expect(
    page.getByText("Opening image · approach.jpg", { exact: true }),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(1);
});

test("guided planning rechecks an ambiguous reference on retry after restart", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.dropResponse = true;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Brief").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits down.");
  await button("Storyboard").click();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  const guided = async () => {
    await button("Brief").click();
    await page.getByLabel("Create missing references with Wan").check();
    await button("Plan timed beats").click();
  };
  await guided();
  await expect(
    page.getByRole("alert").filter({ hasText: /reference generation failed/i }),
  ).toBeVisible({ timeout: 30000 });
  await studio.restart();
  await guided();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /No matching job|reference generation failed/i }),
  ).toBeVisible({ timeout: 30000 });
  expect(generator.submissions).toHaveLength(1);
  generator.faults.dropResponse = false;
  generator.faults.revealHistory = true;
  await button("Plan timed beats").click();
  await expect(button("Apply proposal")).toBeVisible({ timeout: 30000 });
  expect(generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
    expect.stringContaining(rider.details),
    expect.stringContaining(station.details),
  ]);
});

test("save the first assigned image even when the second fails", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  studio.generator.faults.rejectSetting = true;
  await button("Plan from a brief").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits down.");
  await button("Storyboard").click();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await button("Brief").click();
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Setting generation failed/ }),
  ).toBeVisible({ timeout: 30000 });
  await studio.restart();
  await button("Open library").click();
  await button("Cyclist").click();
  await expect(page.getByLabel("Reference category")).toHaveValue("Character");
  await expect(page.getByLabel("Persistent details")).toHaveValue(
    rider.details,
  );
  await expect(
    page.getByLabel("Reference library").getByText(/Wan.*Character.*seed/i),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(1);
  await button("Close library").click();
  studio.generator.faults.rejectSetting = false;
  // A fresh outline might describe the pictures differently after restart.
  studio.reply = (req) => (req.stage === "outline" ? {} : plan(req));
  await button("Brief").click();
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await expect(button("Apply proposal")).toBeVisible();
  expect(studio.generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
    expect.stringContaining(rider.details),
    expect.stringContaining(station.details),
  ]);
  await button("Apply proposal").click();
  await expect(
    page.getByText("Setting · Station", { exact: true }),
  ).toBeVisible();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 2",
  );
  await page.reload();
  await expect(
    page.getByText("Character · Cyclist", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Setting · Station", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /2\. Platform · sits on the bench/ })
    .click();
  await expect(
    page.getByText("Character · Cyclist", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Setting · Station", { exact: true }),
  ).toHaveCount(0);
});

test("use the matching portrait among unrelated images and bind places in picture order on replan", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const harbour = {
    subject: "Harbour",
    role: "Setting",
    details: "Wooden jetty at dusk",
  };
  const outline = [
    beats[0],
    {
      ...beats[1],
      scene: "Pier",
      action: "waits at the harbour",
      pictures: [harbour, rider],
    },
  ];
  studio.reply = (req) => plan(req, outline);
  await button("Open library").click();
  for (const [file, subject, category, details] of [
    ["approach", "Station", "Location", "Bright sun and modern glass"],
    ["signal-box", "Harbour", "Character", harbour.details],
    ["rider", rider.subject, "Character", rider.details],
  ]) {
    await page
      .getByLabel("Import reference")
      .setInputFiles(`examples/cyclist/${file}.jpg`);
    await expect(page.getByLabel("Reference name")).toHaveValue(`${file}.jpg`);
    await page.getByLabel("Reference name").fill(subject);
    await page.getByLabel("Reference category").selectOption(category);
    await page.getByLabel("Persistent details").fill(details);
  }
  await button("Close library").click();
  await button("Plan from a brief").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station then waits at the harbour.");
  await page.getByLabel("Create missing references with Wan").check();
  for (let pass = 0; pass < 2; pass++) {
    if (pass) await button("Brief").click();
    await button("Plan timed beats").click();
    await expect(button("Apply proposal")).toBeVisible({ timeout: 30000 });
    const pier = page.getByLabel("Shot changes").getByRole("listitem").nth(1);
    const proposed = pier.getByLabel("Proposed references");
    if (pass) {
      await expect(pier).toContainText("Retained");
      await expect(proposed).toHaveCount(0);
    } else {
      await expect(proposed).toContainText(
        /1 · Setting.*Harbour.*2 · Character.*Cyclist/s,
      );
      await expect(
        proposed.getByRole("img", { name: "Harbour" }),
      ).toBeVisible();
    }
    expect(studio.generator.submissions.map((g) => g["5"].inputs.text)).toEqual(
      [
        expect.stringContaining(station.details),
        expect.stringContaining(harbour.details),
      ],
    );
    await button("Apply proposal").click();
    await page
      .getByRole("button", { name: /2\. Pier · waits at the harbour/ })
      .click();
    const prompt = page.getByLabel("Render prompt", { exact: true });
    await expect(prompt).toHaveValue(
      /Harbour in <Picture 1>.*Cyclist in <Picture 2>/s,
    );
    await expect(
      page.getByText("Setting · Harbour", { exact: true }),
    ).toBeVisible();
    await button("Open library").click();
    await expect(page.getByLabel("Persistent details")).toHaveValue(
      harbour.details,
    );
    await expect(page.getByLabel("Reference category")).toHaveValue("Location");
    await button("Close library").click();
  }
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  const { generator } = studio;
  generator.outputOverrides.set(3, footage("blue", 10, true));
  generator.outputOverrides.set(4, footage("red", 10, true));
  await generateFilm(page);
  await playFilm(page);
  expect(generator.submissions).toHaveLength(4);
  const portrait = await readFile("examples/cyclist/rider.jpg");
  for (const [shot, index] of [
    [2, "137"],
    [3, "139"],
  ] as const) {
    const graph = generator.submissions[shot];
    const image = String(graph[index].inputs.image);
    expect(generator.inputs.get(image)?.equals(portrait)).toBe(true);
  }
});

test("long film qualification checks both exports and withholds a verdict until human review", async ({
  services,
}, info) => {
  test.setTimeout(300000);
  const { generator, planner } = services;
  services.reply = (request) =>
    plan(
      request,
      [
        "parks the bike outside",
        "enters the signal box",
        "lights a lamp",
        "looks back at the bicycle",
      ].map((action) => ({ ...beats[1], action })),
    );
  const draft = await h3Clip(info.outputPath("d.mp4"), "512x288", "blue");
  const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "red");
  for (let n = 2; n <= 9; n++)
    generator.outputOverrides.set(n, n <= 5 ? draft : final);
  const pass = { status: "pass", reason: "Fixture picture and audio agree." };
  const dir = info.outputPath("study");
  const result = await qualifyLongFilm(dir, "cyclist", {
    backend: generator.url,
    planner,
    filmTimeoutMs: 60000,
    reviews: { draft: [pass], final: [pass] },
  });
  expect(result).toMatchObject({
    status: "awaiting review",
    videoRenders: 8,
    generatedSeconds: 81,
    deliveredSeconds: 40,
    generatedPerDeliveredSecond: 2.025,
    interventions: 0,
    peakVramBytes: 6144,
    attempt: "first-pass",
    draft: { media: { width: 512, height: 288, frames: 960 } },
    final: { media: { width: 1024, height: 576, frames: 960 } },
  });
  expect(generator.submissions).toHaveLength(9);
  const review = JSON.parse(
    await readFile(info.outputPath("study", "review.json"), "utf8"),
  );
  for (const pass of ["draft", "final"]) {
    expect(review[pass]).toMatchObject({
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      watchedWithSound: false,
      criteria: {
        entersFromOutside: "",
        bicycleOutside: "",
        lampLights: "",
        looksBack: "",
        orderedActions: "",
        continuity: "",
        sound: "",
      },
    });
    expect(frameNumbers(info.outputPath("study", `${pass}.mp4`))).toHaveLength(
      960,
    );
    Object.assign(review[pass], {
      watchedWithSound: true,
      reviewSeconds: 45,
      observations: "At 25s the lamp changes.",
    });
    for (const key of Object.keys(review[pass].criteria))
      review[pass].criteria[key] = "pass";
  }
  const evaluate = async () => {
    await writeFile(
      info.outputPath("study", "review.json"),
      JSON.stringify(review),
    );
    return scoreLongFilm(dir);
  };
  await expect(scoreLongFilm(dir)).rejects.toThrow(/incomplete/i);
  review.final.criteria.entersFromOutside = "fail";
  expect(await evaluate()).toMatchObject({
    outcome: "failed",
    disagreements: ["final.entersFromOutside"],
    reviewSeconds: 90,
  });
  review.final.criteria.entersFromOutside = "pass";
  expect(await evaluate()).toMatchObject({
    outcome: "synthetic",
    disagreements: [],
  });
  review.draft.sha256 = review.final.sha256;
  await expect(evaluate()).rejects.toThrow(/match/i);
});

async function courier(services: Services, info: TestInfo) {
  test.setTimeout(300000);
  const { generator } = services;
  services.reply = (request) => {
    const result = plan(
      request,
      [
        "courier speaks",
        "hands over a red box",
        "leaves",
        "watchmaker looks around",
        "opens the box",
        "discovers the ticking watch",
      ].map((action) => ({ ...beats[1], action })),
    );
    return request.stage === "outline"
      ? {
          ...result,
          deliveries: [
            {
              line: 1,
              shot: 1,
              speaker: "Courier",
              language: "English",
              offScreen: false,
            },
          ],
        }
      : result;
  };
  const draft = await h3Clip(info.outputPath("d.mp4"), "512x288", "blue");
  for (let n = 2; n <= 7; n++) generator.outputOverrides.set(n, draft);
}

test("long film qualification records a paused 60-second delivery without promoting uncertain speech", async ({
  services,
}, info) => {
  await courier(services, info);
  const { generator, planner } = services;
  const result = await qualifyLongFilm(info.outputPath("study"), "courier", {
    backend: generator.url,
    planner,
    filmTimeoutMs: 60000,
    reviews: {
      draft: [{ status: "uncertain", reason: "Could not identify speaker." }],
    },
  });
  expect(result).toMatchObject({
    status: "paused",
    reason: "Could not identify speaker.",
    videoRenders: 6,
    generatedSeconds: 60.75,
    deliveredSeconds: 0,
    attempt: "first-pass",
  });
  expect(generator.submissions).toHaveLength(7);
  expect(generator.submissions[1]["136"].inputs.prompt).toContain(
    "This is yours,",
  );
});

test("long film qualification records submitted speech and the final retake in both cost and evidence", async ({
  services,
}, info) => {
  await courier(services, info);
  const { generator, planner } = services;
  const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "red");
  for (let n = 8; n <= 14; n++) generator.outputOverrides.set(n, final);
  const pass = { status: "pass", reason: "All actions present." };
  const result = await qualifyLongFilm(info.outputPath("study"), "courier", {
    backend: generator.url,
    planner,
    filmTimeoutMs: 60000,
    reviews: {
      draft: [pass],
      final: [
        {
          status: "performance",
          reason: "Silent line.",
          shot: 1,
          alternatives: [],
        },
        pass,
      ],
    },
  });
  expect(result).toMatchObject({
    status: "awaiting review",
    attempt: "repaired",
    videoRenders: 13,
    finalRetakes: 1,
    deliveredSeconds: 60,
    final: { media: { frames: 1440 } },
    draft: { media: { frames: 1440 } },
  });
  if (!("submissions" in result)) throw Error("Missing submissions");
  expect(result.submissions).toHaveLength(13);
  expect(
    result.submissions.filter((t) =>
      String(t.graph["136"].inputs.prompt).includes("This is yours,"),
    ).length,
  ).toBe(3);
  expect(generator.submissions).toHaveLength(14);
});

test("long film qualification reports a failed reference job without submission retries", async ({
  services,
}, info) => {
  const { generator, planner } = services;
  services.reply = (request) =>
    plan(
      request,
      ["parks", "enters", "lights", "looks back"].map((action) => ({
        ...beats[0],
        action,
      })),
    );
  generator.faults.rejectSetting = true;
  const result = await qualifyLongFilm(info.outputPath("study"), "cyclist", {
    backend: generator.url,
    planner,
    filmTimeoutMs: 60000,
    reviews: {},
  });
  expect(result).toMatchObject({
    status: "failed",
    reason: expect.stringContaining("Setting generation failed"),
    videoRenders: 0,
    deliveredSeconds: 0,
    generatedSeconds: 0,
  });
  expect(generator.submissions).toHaveLength(1);
});

test("long film qualification recovers the same accepted job and counts a repaired draft once", async ({
  services,
}, info) => {
  test.setTimeout(300000);
  const { generator, planner } = services;
  services.reply = (request) =>
    plan(
      request,
      ["parks", "enters", "lights", "looks back"].map((action) => ({
        ...beats[1],
        action,
      })),
    );
  const draft = await h3Clip(info.outputPath("d.mp4"), "512x288", "blue");
  const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "red");
  for (let n = 2; n <= 10; n++)
    generator.outputOverrides.set(n, n <= 6 ? draft : final);
  const pass = { status: "pass", reason: "Agrees." };
  generator.faults.holdSecond = true;
  const pending = qualifyLongFilm(info.outputPath("study"), "recovery", {
    backend: generator.url,
    planner,
    filmTimeoutMs: 60000,
    reviews: {
      draft: [
        {
          status: "performance",
          shot: 2,
          alternatives: [],
          reason: "Direction reversed.",
        },
        pass,
      ],
      final: [pass],
    },
  });
  try {
    await expect
      .poll(
        () =>
          readFile(info.outputPath("study", "interrupted.json"), "utf8").catch(
            () => "",
          ),
        { timeout: 30000 },
      )
      .toContain('"promptId": "2"');
  } finally {
    generator.release();
    // Wait for studio teardown even if the interruption assertion fails.
    await pending;
  }
  const result = await pending;
  expect(result).toMatchObject({
    status: "awaiting review",
    attempt: "repaired",
    videoRenders: 9,
    generatedSeconds: 91.125,
    recovered: { promptId: "2" },
    directEstimate: { videoRenders: 4, renderMs: expect.any(Number) },
    avoidedFinalRetakes: null,
  });
  expect(generator.submissions).toHaveLength(10);
});
