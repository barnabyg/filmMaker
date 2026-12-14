import { checkJobLayout } from "./job-layout.ts";
import { watch } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import {
  openStandaloneTestRender,
  generateFilm,
  startStudio,
} from "./studio.ts";

async function makeFilm(page: Page, url: string) {
  await page.goto(url);
  await page.getByLabel("Project name").fill("Restored edit");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByLabel("Project workflow").selectOption("wan-text@1");
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  await page
    .getByRole("textbox", { name: "Render prompt", exact: true })
    .fill("Silent red light");
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await generateFilm(page);
  return new URL(page.url()).search;
}

test("restart after the generator accepts a shot recovers the queued render and its film", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  generator.faults.holdResponse = true;
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    const project = await makeFilm(page, studio.url);
    await expect.poll(() => generator.submissions.length).toBe(1);
    const contender = await startStudio(library, generator.url).catch(
      () => undefined,
    );
    try {
      expect(
        contender,
        "A second studio must refuse to open an in-use library",
      ).toBeUndefined();
    } finally {
      await contender?.stop();
    }
    await studio.stop();
    generator.release();
    studio = await startStudio(library, generator.url);
    await page.goto(studio.url + project);
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const player = page.getByLabel("Film player");
    await expect(player).toBeVisible({ timeout: 15000 });
    await expect
      .poll(() => player.evaluate((el: HTMLVideoElement) => el.videoWidth))
      .toBe(512);
    expect(generator.submissions).toHaveLength(1);
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});

test("restart during collection retrieves the recorded output after history expires and a transfer breaks", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  generator.faults.holdMedia = true;
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    const project = await makeFilm(page, studio.url);
    await expect.poll(() => generator.mediaRequests).toBe(1);
    await studio.stop();
    generator.faults.forgetHistory = true;
    generator.faults.holdMedia = false;
    generator.release();
    generator.faults.lostMediaResponses = 1;
    studio = await startStudio(library, generator.url);
    await page.goto(studio.url + project);
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const player = page.getByLabel("Film player");
    await expect(player).toBeVisible({ timeout: 15000 });
    await openStandaloneTestRender(page);
    const takePlayer = page.getByLabel("Take player");
    const src = await takePlayer.getAttribute("src");
    expect(await (await page.request.get(studio.url + src)).body()).toEqual(
      generator.media,
    );
    expect(generator.mediaRequests).toBeGreaterThanOrEqual(3);
    expect(generator.submissions).toHaveLength(1);
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});

test("an unconfirmed submission can be checked again against history without duplicating the shot", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  generator.faults.dropResponse = true;
  generator.faults.unavailableQueue = true;
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await makeFilm(page, studio.url);
    await openStandaloneTestRender(page);
    const recheck = page.getByRole("button", { name: "Recheck generator" });
    await expect(recheck).toBeVisible({ timeout: 20000 });
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    const generate = page.getByRole("button", {
      name: "Generate",
      exact: true,
    });
    await expect(generate).toHaveAccessibleDescription("Needs attention");
    await generate.click();
    await expect(page.getByRole("region", { name: "Film job" })).toContainText(
      "Needs review",
    );
    expect(generator.submissions).toHaveLength(1);
    generator.faults.revealHistory = true;
    await page.reload();
    await page.getByRole("button", { name: "Brief", exact: true }).click();
    await expect(generate).toHaveAccessibleDescription("Needs attention");
    await generate.click();
    const job = page.getByRole("region", { name: "Film job" });
    await expect(job.getByRole("alert")).toContainText("Film failed");
    const recover = job.getByRole("button", { name: "Recheck shot 1" });
    await checkJobLayout(recover, info);
    await recover.click();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const player = page.getByLabel("Film player");
    await expect(player).toBeVisible({ timeout: 30000 });
    await expect
      .poll(() => player.evaluate((el: HTMLVideoElement) => el.videoWidth))
      .toBe(512);
    await expect(generate).toHaveAccessibleDescription("");
    await generate.click();
    await expect(job.getByRole("status")).toContainText("Film complete");
    await expect(recover).toHaveCount(0);
    expect(generator.submissions).toHaveLength(1);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("interrupting assembly keeps the complete film playable and rebuilds the trimmed edit from saved takes", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    const project = await makeFilm(page, studio.url);
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const player = page.getByLabel("Film player");
    await expect(player).toBeVisible({ timeout: 30000 });
    const original = await player.getAttribute("src");
    if (!original) throw Error("Missing original film");
    const exports = path.join(
      library,
      new URLSearchParams(project).get("project") ?? "",
      "exports",
    );
    const watcher = watch(exports);
    try {
      const killed = new Promise<void>((resolve, reject) => {
        watcher.on("change", (_, name) => {
          if (name?.toString().startsWith("build-")) {
            watcher.close();
            studio.stop().then(resolve, reject);
          }
        });
      });
      await page.getByLabel("Trim start (frames)").fill("4");
      await page.getByRole("button", { name: "Apply trims" }).click();
      await expect(
        page.getByRole("button", { name: "Generate", exact: true }),
      ).toHaveAccessibleDescription("Assembling");
      await killed;
    } finally {
      watcher.close();
    }
    studio = await startStudio(library, generator.url);
    await page.goto(studio.url + original);
    await expect
      .poll(() =>
        page.locator("video").evaluate((v: HTMLVideoElement) => v.duration),
      )
      .toBe(1);
    await page.goto(studio.url + project);
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await expect(player).toBeVisible({ timeout: 30000 });
    await expect(player).not.toHaveAttribute("src", original, {
      timeout: 30000,
    });
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.duration))
      .toBe(0.75);
    expect(generator.submissions).toHaveLength(1);
    expect(
      (await readdir(exports)).filter((name) => name.startsWith("build-")),
    ).toEqual([]);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
