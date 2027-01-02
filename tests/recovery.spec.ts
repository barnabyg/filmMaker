import { checkJobLayout } from "./job-layout.ts";
import { watch } from "node:fs";
import { chmod, readdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import {
  openStandaloneTestRender,
  restartInGenerate,
  generateFilm,
  startStudio,
} from "./studio.ts";

async function makeFilm(
  page: Page,
  url: string,
  prompts = ["Silent red light"],
) {
  await page.goto(url);
  await page.getByLabel("Project name").fill("Restored edit");
  await page.getByLabel("Full H3 takes").uncheck();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await page.getByLabel("Project workflow").selectOption("wan-text@1");
  for (const prompt of prompts) {
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    await page
      .getByRole("textbox", { name: "Render prompt", exact: true })
      .fill(prompt);
  }
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await generateFilm(page);
  return new URL(page.url()).search;
}

test("review offers browser recovery and distinguishes the saved edits from the download", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    await makeFilm(page, studio.url);
    await expect(button("Review cut")).toBeVisible({ timeout: 30000 });
    await button("Storyboard").click();
    const prompt = page.getByLabel("Render prompt", { exact: true });
    await prompt.fill("Steady green light");
    await page.reload();
    await expect(button("Review & export")).toHaveAttribute(
      "aria-current",
      "step",
    );
    await expect(button("Restore draft")).toBeVisible();
    await button("Restore draft").click();
    await expect(prompt).toHaveValue("Steady green light");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    // Choose Review while the storyboard request is still in flight.
    await page.route(
      "**/storyboard",
      async (route) => {
        await expect(button("Storyboard")).toHaveAttribute(
          "aria-current",
          "step",
        );
        await button("Review & export").click();
        await route.continue();
      },
      { times: 1 },
    );
    await page.reload();
    const selected = page.getByRole("region", { name: "Selected cut" });
    await expect(selected).toContainText("Revision 2 is not in this download");
    await expect(
      selected.getByRole("link", { name: "Download film" }),
    ).toHaveAttribute("href", "/api/films/1/media");
    expect(generator.submissions).toHaveLength(1);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("retry of a failed Same seed retake keeps its generated opening and seed", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await page.getByLabel("Project name").fill("Yellow bicycle");
    await page.getByLabel("Full H3 takes").uncheck();
    await click("Create project");
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-opening@1");
    await click("Add shot");
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("A yellow bicycle");
    await click("Save storyboard");
    await generateFilm(page);
    await expect(page.getByRole("button", { name: "Review cut" })).toBeVisible({
      timeout: 30000,
    });
    await click("Review cut");
    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByLabel("Retake shot 1", { exact: true }).check();
    await page.getByLabel("Retake seed").selectOption("same");
    generator.outputOverrides.set(2, Buffer.from("broken"));
    await click("Render 1 marked shot");
    await click("Render");
    const retry = page.getByRole("button", { name: "Retry film" });
    await expect(retry).toBeEnabled({ timeout: 30000 });
    await page.reload();
    await expect(retry).toBeEnabled();
    await click("Create");
    await expect(
      page.getByLabel("Allow automatic image generation"),
    ).toBeChecked();
    await click("Review & export");
    await expect(
      page.getByRole("region", { name: "Selected cut" }),
    ).toContainText("Job 2 failed");
    await expect(page.getByLabel("Film player")).toHaveAttribute(
      "src",
      "/api/films/1/media",
    );
    expect(generator.submissions).toHaveLength(2);
    await click("Render");
    await retry.click();
    await expect(page.getByRole("region", { name: "Film job" })).toContainText(
      "Retakes ready",
      { timeout: 30000 },
    );
    const [first, failed, retried] = generator.submissions;
    expect(generator.submissions).toHaveLength(3);
    expect(first["113"]).toBeDefined();
    expect(retried["113"]).toBeUndefined();
    expect(retried["15"]?.inputs.image).toBe(failed["15"].inputs.image);
    expect(retried["10"].inputs.noise_seed).toBe(
      first["110"].inputs.noise_seed,
    );
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("retry after automatic reassembly uses the failed replacement's completed take in its new position", async ({
  page,
}, info) => {
  test.setTimeout(240000);
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const query = await makeFilm(page, studio.url, [
      "Silent red light",
      "Blue bell rings",
    ]);
    const endpoint =
      studio.url +
      "/api/projects/" +
      new URLSearchParams(query).get("project") +
      "/films";
    const state = async () => (await page.request.get(endpoint)).json();
    const tab = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("button", { name: "Review cut" })).toBeVisible({
      timeout: 30000,
    });
    generator.outputOverrides.set(4, Buffer.from("damaged media"));
    await generateFilm(page);
    const retry = page.getByRole("button", { name: "Retry film" });
    await expect(retry).toBeEnabled({ timeout: 30000 });
    const { latest: failed, current: original } = await state();
    await tab("Storyboard");
    await tab("Move up");
    await tab("Save storyboard");
    await expect
      .poll(async () => (await state()).current.takeIds, { timeout: 30000 })
      .toEqual([...original.takeIds].reverse());
    await page.reload();
    await tab("Render");
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(page.getByRole("button", { name: "Review cut" })).toBeVisible({
      timeout: 30000,
    });
    expect((await state()).current.takeIds[1]).toBe(failed.takeIds[0]);
    expect(generator.submissions).toHaveLength(5);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("retry after a restart reuses the first shot and ignores a stale second retry", async ({
  page,
}, info) => {
  test.setTimeout(240000);
  const generator = await startGenerator(info.outputPath("backend"));
  generator.outputOverrides.set(2, Buffer.from("damaged media"));
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    const query = await makeFilm(page, studio.url, [
      "Silent red light",
      "Blue bell rings",
    ]);
    const job = page.getByRole("region", { name: "Film job" });
    await expect(job.getByRole("alert")).toContainText("Film failed · Shot 2", {
      timeout: 30000,
    });
    studio = await restartInGenerate(
      page,
      studio,
      library,
      generator.url,
      query,
    );
    const endpoint =
      studio.url +
      "/api/projects/" +
      new URLSearchParams(query).get("project") +
      "/films";
    const failed = (await (await page.request.get(endpoint)).json()).latest;
    const retry = page.getByRole("button", { name: "Retry film", exact: true });
    await expect(retry).toBeVisible();
    await checkJobLayout(retry, info);
    await retry.click();
    const review = page.getByRole("button", { name: "Review cut" });
    await expect(review).toBeVisible({ timeout: 30000 });
    await review.click();
    await expect(page.getByLabel("Film player")).toBeVisible();
    const stale = await page.request.post(endpoint, {
      data: {
        action: "retry",
        cutId: failed.id,
        revision: failed.board.revision,
        settings: failed.settings,
      },
    });
    expect(stale.ok()).toBe(false);
    const { current } = await (await page.request.get(endpoint)).json();
    expect(current.takeIds[0]).toBe(failed.takeIds[0]);
    expect(current.takeIds[1]).not.toBe(failed.takeIds[1]);
    expect(generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
      "Silent red light",
      "Blue bell rings",
      "Blue bell rings",
    ]);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("restart after the generator accepts a shot recovers the queued render and its film", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("backend"));
  generator.faults.holdResponse = true;
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    const project = await makeFilm(page, studio.url);
    await expect.poll(() => generator.submissions.length).toBe(1);
    await page.goto(studio.url);
    await expect(page.getByRole("listitem")).toContainText("Rendering");
    await page.getByRole("link", { name: "Restored edit" }).click();
    await expect(
      page.getByRole("region", { name: "Rendering monitor" }),
    ).toBeVisible();
    expect(generator.submissions).toHaveLength(1);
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
  test.setTimeout(240000);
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
  test.setTimeout(180000);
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
      name: "Render",
      exact: true,
    });
    await expect(generate).toHaveAccessibleDescription("Needs attention");
    await generate.click();
    await expect(page.getByRole("region", { name: "Film job" })).toContainText(
      "Needs review",
    );
    expect(generator.submissions).toHaveLength(1);
    const endpoint = `${studio.url}/api/projects/${new URL(page.url()).searchParams.get("project")}/films`;
    const { latest } = await (await page.request.get(endpoint)).json();
    const request = {
      revision: latest.board.revision,
      settings: latest.settings,
    };
    for (const data of [
      request,
      { ...request, action: "retry", cutId: latest.id },
    ]) {
      const response = await page.request.post(endpoint, { data });
      expect(response.ok()).toBe(false);
      expect(await response.text()).toContain("Recheck");
    }
    await expect(
      page.getByRole("button", { name: "Render final now", exact: true }),
    ).toBeDisabled();
    await expect(page.getByRole("button", { name: "Retry film" })).toHaveCount(
      0,
    );
    generator.faults.revealHistory = true;
    await page.reload();
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(generate).toHaveAccessibleDescription("Needs attention");
    await generate.click();
    const job = page.getByRole("region", { name: "Film job" });
    await expect(job.getByRole("alert")).toContainText(
      "Shot 1 submission unconfirmed",
    );
    const recover = job.getByRole("button", { name: "Recheck shot 1" });
    await checkJobLayout(recover, info);
    await recover.click();
    const repeated = await page.request.post(
      endpoint.replace(/films$/, "takes"),
      { data: { action: "recheck", takeId: latest.takeIds[0] } },
    );
    expect(repeated.ok()).toBe(false);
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

test("malformed and incomplete history keep the same accepted job available for recheck", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    generator.faults.malformedHistory = true;
    const query = await makeFilm(page, studio.url);
    const recheck = page.getByRole("button", { name: "Recheck shot 1" });
    await expect(recheck).toBeEnabled({ timeout: 20000 });
    studio = await restartInGenerate(
      page,
      studio,
      library,
      generator.url,
      query,
    );
    generator.faults.malformedHistory = false;
    generator.faults.incompleteHistory = true;
    await recheck.click();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      "Needs review",
      { timeout: 20000 },
    );
    await expect(recheck).toBeEnabled();
    await expect(page.getByRole("button", { name: "Retry film" })).toHaveCount(
      0,
    );
    generator.faults.incompleteHistory = false;
    await recheck.click();
    await page
      .getByRole("button", { name: "Review cut" })
      .click({ timeout: 30000 });
    await expect(page.getByLabel("Film player")).toBeVisible();
    expect(generator.submissions).toHaveLength(1);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

// Hold an abandoned file through publication. POSIX allows unlinking open
// files, so withhold directory write permission there instead.
async function lockTemporaryFile(directory: string) {
  const file = path.join(directory, "locked.tmp");
  await writeFile(file, "in use");
  if (process.platform !== "win32") {
    await chmod(directory, 0o500);
    return async () => {
      await chmod(directory, 0o700).catch((error) => {
        if (error.code !== "ENOENT") throw error;
      });
    };
  }
  const child = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "$ErrorActionPreference = 'Stop'; $handle = [System.IO.File]::OpenRead($env:LOCK_FILE); [Console]::WriteLine('locked'); [Console]::ReadLine(); $handle.Dispose()",
    ],
    {
      env: { ...process.env, LOCK_FILE: file },
      windowsHide: true,
      timeout: 180000,
    },
  );
  const closed = once(child, "close");
  const result = await Promise.race([once(child.stdout, "data"), closed]);
  expect(String(result[0]).trim()).toBe("locked");
  return async () => {
    child.stdin.end("\n");
    await closed;
  };
}

test("interrupting assembly keeps the complete film playable and publishes the trimmed edit despite a locked temporary file", async ({
  page,
}, info) => {
  test.setTimeout(300000);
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
    let abandoned = "";
    try {
      const killed = new Promise<void>((resolve, reject) => {
        watcher.on("change", (_, name) => {
          if (name?.toString().startsWith("build-")) {
            abandoned = name.toString();
            watcher.close();
            studio.stop().then(resolve, reject);
          }
        });
      });
      await page.getByRole("tab", { name: "Compare & trim" }).click();
      await page.getByLabel("Trim start (frames)").fill("4");
      await page.getByRole("button", { name: "Apply trims" }).click();
      await expect(
        page.getByRole("button", { name: "Render", exact: true }),
      ).toHaveAccessibleDescription("Assembling");
      await killed;
    } finally {
      watcher.close();
    }
    const unlock = await lockTemporaryFile(path.join(exports, abandoned));
    try {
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
    } finally {
      await unlock();
    }
    await expect
      .poll(
        async () =>
          (await readdir(exports)).filter((name) => name.startsWith("build-")),
        { timeout: 30000 },
      )
      .toEqual([]);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
