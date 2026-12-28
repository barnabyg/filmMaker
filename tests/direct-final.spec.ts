import { expect, type Page } from "@playwright/test";
import { exportCut } from "../qualification/first-cut.ts";
import { frameNumbers } from "./footage.ts";
import { mockDraft, test, type Studio } from "./planning-fixture.ts";

const scenario = "A cyclist enters the station and sits on the bench.";

test("contradictory first-cut requests never authorise video", async ({
  page,
  studio,
}) => {
  await page.waitForURL(/project=/);
  const url = new URL(page.url());
  const project = new URL(
    `/api/projects/${url.searchParams.get("project")}`,
    url,
  );
  const board = await (await page.request.get(`${project}/storyboard`)).json();
  for (const flags of [
    { reviewDraft: true, automatic: true },
    { direct: true, reviewDraft: true },
    { direct: true, automatic: true },
  ]) {
    const response = await page.request.post(`${project}/films`, {
      data: {
        ...board,
        brief: { ...board.brief, scenario },
        action: "first-cut",
        ...flags,
      },
    });
    expect(response.ok()).toBeFalsy();
    expect(await response.text()).toContain("Choose one first cut mode");
  }
  expect(studio.generator.submissions).toHaveLength(0);
});

test("unavailable Web Audio peak analysis leaves a verified direct final playable", async ({
  page,
  studio,
}, info) => {
  await prepare(page, studio);
  await page.getByRole("button", { name: "Render final now" }).click();
  await page
    .getByRole("button", { name: "Review cut" })
    .click({ timeout: 60000 });
  const player = page.getByLabel("Film player");
  await expect(player).toBeVisible();
  const src = await player.getAttribute("src");
  await page.evaluate(() => {
    Object.defineProperty(window, "AudioContext", { value: undefined });
  });
  const result = await exportCut(
    page,
    Number(src?.split("/")[3]),
    "final",
    info.outputPath("verified.mp4"),
    20,
    1024,
    576,
    24,
    "advisory",
  );
  expect(result).toMatchObject({
    audible: null,
    peakDb: null,
    deliveredSeconds: 20,
  });
});

test("Direct final keeps the advertised size when the planner selects H3", async ({
  page,
  studio,
}) => {
  await page.getByLabel("Project workflow").selectOption("");
  await prepare(page, studio);
  await page.getByText("Film format", { exact: true }).click();
  await page.getByLabel("Film frame rate").fill("24");
  await expect(page.getByLabel("First cut settings")).toContainText(
    "Final 1024 × 576",
  );
  await page.getByRole("button", { name: "Render final now" }).click();
  await page
    .getByRole("button", { name: "Review cut" })
    .click({ timeout: 60000 });
  await expect(page.getByLabel("Film player")).toBeVisible({ timeout: 60000 });
  for (const graph of studio.generator.submissions.slice(2))
    expect(graph["136"].inputs).toMatchObject({ width: 1024, height: 576 });
});

async function prepare(page: Page, studio: Studio) {
  await mockDraft(studio.generator, "1024x576");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("Scenario").fill(scenario);
  await page.getByLabel("First cut mode").selectOption("direct");
}

test("one brief delivers a direct final after browser closure and restart", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  await prepare(page, studio);
  generator.faults.holdHistory = 3;
  const sizes = page.getByLabel("First cut settings");
  await expect(page.getByText(/full render cost/)).toBeVisible();
  await expect(sizes).toContainText("Final 1024 × 576");
  await expect(sizes).not.toContainText("Draft");
  await page.getByRole("button", { name: "Render final now" }).click();
  try {
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(3);
    await studio.restart();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      "Direct final",
    );
    await page.close();
  } finally {
    generator.release();
  }
  await expect
    .poll(() => generator.submissions.length, { timeout: 60000 })
    .toBe(4);
  const reopened = await page.context().newPage();
  await reopened.goto(page.url());
  await reopened.getByRole("button", { name: "Review & export" }).click();
  const player = reopened.getByLabel("Film player");
  await expect(player).toBeVisible({ timeout: 90000 });
  await player.evaluate((video: HTMLVideoElement) => video.play());
  const report = reopened.getByLabel("Delivery result");
  await expect(report).toContainText("Verified");
  await expect(report).toContainText("Picture · skipped");
  await expect(report).toContainText("Sound · skipped");
  await expect(reopened.getByLabel("Draft player")).toHaveCount(0);
  await expect(
    reopened.getByRole("button", { name: "Render final" }),
  ).toHaveCount(0);
  const download = reopened.waitForEvent("download");
  await reopened.getByRole("link", { name: "Download film" }).click();
  expect(frameNumbers(await (await download).path())).toHaveLength(480);
  expect(generator.submissions).toHaveLength(4);
  for (const graph of generator.submissions.slice(2))
    expect(graph["136"].inputs).toMatchObject({ width: 1024, height: 576 });
});

test("an unavailable reviewer leaves a playable direct final with persistent warnings", async ({
  page,
  studio,
}) => {
  studio.environment.FILMMAKER_VISION_MODEL = "";
  await expect(
    page.getByRole("button", { name: "Create", exact: true }),
  ).toBeVisible();
  await studio.restart();
  await prepare(page, studio);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const review = page.getByLabel("Review references, picture and sound");
  await expect(review).toBeVisible();
  await review.check();
  await button("Render final now").click();
  await button("Review cut").click({ timeout: 60000 });
  const result = page.getByLabel("Delivery result");
  await expect(result).toContainText("Completed with warnings", {
    timeout: 90000,
  });
  await expect(result).toContainText("No local vision model configured", {
    timeout: 60000,
  });
  await expect(result).toContainText(/Sound · Inconclusive/, {
    timeout: 60000,
  });
  await studio.restart();
  await button("Review & export").click();
  await expect(result).toContainText("No local vision model configured");
  await expect(result).toContainText("Completed with warnings");
  await expect(page.getByLabel("Film player")).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(4);
});

test("a wrong action stays timecoded and never requests a retake", async ({
  page,
  studio,
}) => {
  await prepare(page, studio);
  // The recovery fixture otherwise keeps completed videos in queue_running.
  studio.generator.faults.unavailableQueue = true;
  studio.picture = ([frame], shot) => ({
    shot: {
      frame,
      status: shot === 1 ? "issue" : "consistent",
      observation:
        shot === 1
          ? "Rider leaves the station."
          : "The rider sits on the bench.",
    },
    join: {
      frame,
      status: "uncertain",
      observation: "The change of view obscures the bench.",
    },
  });
  await page.getByLabel("Review references, picture and sound").check();
  await page.getByRole("button", { name: "Render final now" }).click();
  const job = page.getByLabel("Film job", { exact: true });
  await expect(job).toContainText("Picture · Fail", { timeout: 60000 });
  await studio.restart();
  await page.getByRole("button", { name: "Review & export" }).click();
  const result = page.getByLabel("Delivery result");
  await expect(result).toContainText("Completed with warnings");
  await result.getByText(/Review findings/).click();
  await expect(
    result.getByText(/0.00 s · fail · Rider leaves the station/),
  ).toBeVisible();
  studio.picture = () => ({});
  await page.getByRole("button", { name: "Inspect picture" }).click();
  await expect(
    page.getByLabel("Visual review").getByRole("status"),
  ).toContainText("Inconclusive", { timeout: 30000 });
  await page.reload();
  await page.getByRole("button", { name: "Review & export" }).click();
  await expect(result).toContainText("Picture · Fail");
  await expect(result).toContainText("Rider leaves the station.");
  expect(studio.generator.submissions).toHaveLength(4);
});

test("an undecodable direct take fails without publishing a film or substituting a draft", async ({
  page,
  studio,
}) => {
  await prepare(page, studio);
  studio.generator.outputOverrides.set(4, Buffer.from("invalid media"));
  await page.getByRole("button", { name: "Render final now" }).click();
  const job = page.getByLabel("Film job", { exact: true });
  await expect(job).toContainText(/Failed.*Shot 2.*decode/s, {
    timeout: 60000,
  });
  await page.getByRole("button", { name: "Review & export" }).click();
  await expect(page.getByRole("link", { name: "Download film" })).toHaveCount(
    0,
  );
  expect(studio.generator.submissions).toHaveLength(4);
});

test("cancelling a direct final leaves the second video unsubmitted after restart", async ({
  page,
  studio,
}) => {
  await prepare(page, studio);
  const { generator } = studio;
  generator.faults.holdHistory = 3;
  const job = page.getByLabel("Film job", { exact: true });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    await button("Render final now").click();
    await expect
      .poll(() => generator.submissions.length, { timeout: 60000 })
      .toBe(3);
    page.once("dialog", (dialog) => dialog.accept());
    await button("Cancel remaining shots").click();
    await expect(job).toContainText("Cancelling");
  } finally {
    generator.release();
  }
  await expect(job).toContainText("Film cancelled", { timeout: 60000 });
  await studio.restart();
  await button("Render").click();
  await expect(job).toContainText("Direct final · Film cancelled");
  expect(generator.submissions).toHaveLength(3);
});
