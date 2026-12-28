import { expect, type Page, type TestInfo } from "@playwright/test";
import type { Assessment } from "../server/repair-review.ts";
import { footage, frameNumbers, h3Clip } from "./footage.ts";
import { test, type Studio } from "./planning-fixture.ts";

test("Automatic explains missing evidence and rejects client qualification before planning", async ({
  page,
  studio,
}) => {
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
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
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("radio", { name: "Make a first cut" }).check();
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
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits on the bench.");
  await page.getByLabel("First cut mode").selectOption("automatic");
  await expect(page.getByLabel("Extra video render limit")).toBeVisible();
  await page.getByLabel("Extra video render limit").fill(String(limit));
  await page
    .getByRole("button", { name: "Start automatic review and repair" })
    .click();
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
