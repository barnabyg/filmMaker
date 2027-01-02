import { desktop } from "./desktop.ts";
import { longPrompt } from "./long-prompt.ts";
import { checkJobLayout } from "./job-layout.ts";
import { expect, test, type Browser, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";

async function exportWhileAway(
  browser: Browser,
  info: TestInfo,
  pause: boolean,
) {
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  const context = await browser.newContext({ viewport: desktop });
  try {
    const page = await context.newPage();
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Rain and thunder");
    await page.getByLabel("Full H3 takes").uncheck();
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    const firstPrompt = pause ? longPrompt : "Silent red light";
    for (const prompt of [firstPrompt, "Blue bell rings"]) {
      await page.getByRole("button", { name: "Add shot", exact: true }).click();
      await page
        .getByRole("textbox", { name: "Render prompt", exact: true })
        .last()
        .fill(prompt);
      await page
        .getByLabel("Cut duration (seconds)", { exact: true })
        .last()
        .fill("1");
    }
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await generateFilm(page);
    await expect(
      page.getByText("Rendering film", { exact: false }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByRole("button", { name: "Move up" }).click();
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await expect(page.getByText("Saved revision 2")).toBeVisible();
    const progress = page.getByRole("region", { name: "Film job" });
    if (pause) {
      await page.getByRole("button", { name: "Create", exact: true }).click();
      const generate = page.getByRole("button", {
        name: "Render",
        exact: true,
      });
      await expect(generate).toHaveAccessibleDescription("Rendering 1 of 2");
      await expect(progress).toHaveCount(0);
      await generate.press("Enter");
      await expect(
        progress.getByText("Rendering film · storyboard revision 1"),
      ).toBeInViewport({ ratio: 1 });
      await expect(progress).toContainText("Latest saved revision 2");
      await expect(page.getByText(/Estimated remaining/)).toHaveCount(0);
      const pauseButton = progress.getByRole("button", {
        name: "Pause after active shot",
      });
      await checkJobLayout(pauseButton, info);
      await expect(
        page.getByRole("button", {
          name: /^1\. subject_definitions: .{1,80}….*Rendering/,
        }),
      ).toBeVisible();
      await progress
        .getByRole("button", { name: "Job details" })
        .press("Enter");
      await expect(
        progress.getByText("Last backend update · No response recorded"),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(
        progress.getByRole("button", { name: "Job details" }),
      ).toBeFocused();
      await expect(
        progress.getByText(/^Active shot 1 · subject_definitions: .{1,80}…$/),
      ).toBeVisible();
      const view = page.getByRole("button", { name: "View prompt for shot 1" });
      await expect(view).toBeVisible();
      await view.press("Enter");
      const details = page.getByRole("dialog", { name: "Job details" });
      const first = details.getByText("Prompt for shot 1", { exact: true });
      await expect(first).toBeFocused();
      const submitted = details.getByText(longPrompt, { exact: true });
      await expect(submitted).toBeVisible();
      expect(await submitted.innerText()).toBe(longPrompt);
      await details
        .getByText("Prompt for shot 2", { exact: true })
        .press("Space");
      await expect(
        details.getByText("Blue bell rings", { exact: true }),
      ).toBeVisible();
      await expect(submitted).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(view).toBeFocused();
      await pauseButton.click();
      await expect(generate).toHaveAccessibleDescription("Pausing");
      await expect(
        progress.getByText("Pausing after the active shot"),
      ).toBeVisible();
      await expect(
        progress.getByRole("button", { name: "Resume film" }),
      ).toHaveCount(0);
    }
    const query = new URL(page.url()).search;
    const id = new URL(page.url()).searchParams.get("project");
    const { latest: frozen } = await (
      await page.request.get(`${studio.url}/api/projects/${id}/films`)
    ).json();
    if (!pause) {
      await page.reload();
      const generate = page.getByRole("button", {
        name: "Render",
        exact: true,
      });
      await expect(generate).toHaveAccessibleDescription("Rendering 1 of 2");
      await page
        .getByRole("status", { name: "Studio status" })
        .getByText("Rendering 1 of 2")
        .click();
      await expect(progress).toContainText("storyboard revision 1");
      await expect(progress).toContainText("Active shot 1 · Silent red light");
      expect(generator.submissions).toHaveLength(1);
    }
    await context.close();
    if (pause) {
      await studio.stop();
      studio = await startStudio(library, generator.url);
    }
    const projectUrl = studio.url + query;
    generator.release();
    if (!pause)
      await expect
        .poll(() => generator.submissions.length, { timeout: 30000 })
        .toBe(2);
    const reopened = await browser.newPage({ viewport: desktop });
    try {
      await reopened.goto(projectUrl);
      if (pause) {
        const job = reopened.getByRole("region", { name: "Film job" });
        const generate = reopened.getByRole("button", {
          name: "Render",
          exact: true,
        });
        await expect(generate).toHaveAccessibleDescription("Paused", {
          timeout: 30000,
        });
        await generate.click();
        await expect(job.getByText("Paused", { exact: true })).toBeVisible();
        await expect(job.getByText("1 of 2 shots completed")).toBeVisible();
        await expect(job.getByText(/Elapsed · \d/)).toBeVisible();
        await job.getByRole("button", { name: "Job details" }).click();
        const update = job.locator("time");
        await expect(update).toHaveAttribute("datetime", /^\d{4}-/);
        const lastUpdate = await update.getAttribute("datetime");
        await expect(job.getByRole("listitem").nth(1)).toHaveText(
          /Blue bell rings.*Queued/,
        );
        // A second caller can submit and finish a film while the first stays paused.
        const other = await browser.newPage({ viewport: desktop });
        try {
          await other.goto(studio.url);
          await other.getByLabel("Project name").fill("Separate project");
          await other.getByLabel("Full H3 takes").uncheck();
          await other.getByRole("button", { name: "Create project" }).click();
          await other
            .getByRole("button", { name: "Storyboard", exact: true })
            .click();
          await other.getByLabel("Project workflow").selectOption("wan-text@1");
          await other
            .getByRole("button", { name: "Add shot", exact: true })
            .click();
          await other
            .getByRole("textbox", { name: "Render prompt", exact: true })
            .fill("Independent green light");
          await other
            .getByRole("button", { name: "Save storyboard", exact: true })
            .click();
          await generateFilm(other);
          await other
            .getByRole("button", { name: "Review & export", exact: true })
            .click();
          await expect(other.getByLabel("Film player")).toBeVisible({
            timeout: 60000,
          });
        } finally {
          await other.close();
        }
        expect(generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
          firstPrompt,
          "Independent green light",
        ]);
        expect(await update.getAttribute("datetime")).toBe(lastUpdate);
        await reopened.keyboard.press("Escape");
        await reopened.getByRole("button", { name: "Resume film" }).click();
      }
      await reopened
        .getByRole("button", { name: "Review & export", exact: true })
        .click();
      const player = reopened.getByLabel("Film player");
      await expect(player).toBeVisible({ timeout: 60000 });
      await expect
        .poll(() => player.evaluate((el: HTMLVideoElement) => el.videoWidth))
        .toBe(512);
      if (pause)
        expect(generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
          firstPrompt,
          "Independent green light",
          "Blue bell rings",
        ]);
      await expect(
        reopened.getByText(/Cut \d+ · storyboard revision 2/),
      ).toBeVisible({ timeout: 15000 });
      await expect(
        reopened.getByRole("button", { name: "Render", exact: true }),
      ).toHaveAccessibleDescription("");
      if (pause) {
        await reopened.getByRole("tab", { name: "Compare & trim" }).click();
        const cut = reopened.getByRole("region", { name: "Cut editor" });
        const review = cut.getByLabel("Review shot");
        await reopened
          .getByText("Prompt for shot 1", { exact: true })
          .press("Space");
        await expect(
          cut.getByText("Blue bell rings", { exact: true }),
        ).toBeVisible();
        await review.selectOption({ index: 1 });
        await expect(cut.getByText(longPrompt, { exact: true })).toBeVisible();
        await expect(review.locator("option:checked")).toHaveText(
          /^2\. subject_definitions: .{1,80}…$/,
        );
      }
      const src = `/api/films/${frozen.id}/media`;
      await expect(player).not.toHaveAttribute("src", src);
      const { current } = await (
        await reopened.request.get(`${studio.url}/api/projects/${id}/films`)
      ).json();
      expect(current.takeIds).toEqual([...frozen.takeIds].reverse());
      expect(generator.submissions).toHaveLength(pause ? 3 : 2);
      const bytes = await (
        await reopened.request.get(new URL(src, projectUrl).href)
      ).body();
      const film = info.outputPath("film.mp4");
      await writeFile(film, bytes);
      const probe = JSON.parse(
        execFileSync(
          "ffprobe",
          ["-v", "error", "-show_streams", "-of", "json", film],
          { encoding: "utf8", timeout: 60000 },
        ),
      );
      expect(
        probe.streams.find(
          (s: { codec_type: string }) => s.codec_type === "video",
        ),
      ).toMatchObject({
        width: 512,
        height: 288,
        r_frame_rate: "16/1",
        nb_frames: "32",
      });
      const frames = execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-i",
          film,
          "-vf",
          "crop=8:8,scale=1:1",
          "-pix_fmt",
          "rgb24",
          "-f",
          "rawvideo",
          "pipe:1",
        ],
        { timeout: 60000 },
      );
      for (let i = 0; i < 32; i++) {
        expect(frames[i * 3 + (i < 16 ? 0 : 2)]).toBeGreaterThan(200);
        expect(frames[i * 3 + (i < 16 ? 2 : 0)]).toBeLessThan(40);
      }
      const pcm = execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-i",
          film,
          "-map",
          "0:a:0",
          "-ac",
          "1",
          "-ar",
          "16000",
          "-f",
          "s16le",
          "pipe:1",
        ],
        { timeout: 60000 },
      );
      function peak(start: number, end: number) {
        let max = 0;
        for (let sample = start; sample < end; sample++)
          max = Math.max(max, Math.abs(pcm.readInt16LE(sample * 2)));
        return max;
      }
      expect(peak(500, 15500)).toBeLessThan(20);
      expect(peak(16500, 31500)).toBeGreaterThan(1000);
    } finally {
      await reopened.close();
    }
  } finally {
    generator.release();
    await context.close();
    await studio.stop();
    await generator.stop();
  }
}

test("a film completes while the browser is closed and plays its frozen shots in order with sound in place", async ({
  browser,
}, info) => {
  await exportWhileAway(browser, info, false);
});
test("a film pauses after the active shot and resumes once after reopening", async ({
  browser,
}, info) => {
  await exportWhileAway(browser, info, true);
});

test("a failed replacement leaves the last verified film playable", async ({
  page,
}, info) => {
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Revisions");
    await page.getByLabel("Full H3 takes").uncheck();
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    const prompt = page.getByRole("textbox", {
      name: "Render prompt",
      exact: true,
    });
    await prompt.fill(longPrompt);
    await page.getByText("Film format", { exact: true }).click();
    await page.getByLabel("Aspect ratio").selectOption("portrait");
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await page.getByLabel("Film frame rate").fill("24");
    await generateFilm(page);
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const player = page.getByLabel("Film player");
    await expect(player).toBeVisible({ timeout: 60000 });
    const original = await player.getAttribute("src");
    if (!original) throw Error("Missing playable film");
    const mediaUrl = new URL(original, page.url()).href;
    const before = await (await page.request.get(mediaUrl)).body();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await prompt.fill("Short fragment");
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await generateFilm(page);
    const job = page.getByRole("region", { name: "Film job" });
    await expect(job.getByRole("status")).toHaveText(
      "Rendering film · storyboard revision 2",
    );
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await expect(player).toHaveAttribute("src", original);
    const generate = page.getByRole("button", {
      name: "Render",
      exact: true,
    });
    await expect(generate).toHaveAccessibleDescription("Needs attention", {
      timeout: 60000,
    });
    await generate.click();
    await expect(
      page.getByText("Film failed · Shot 1 is shorter than its cut duration."),
    ).toBeVisible({ timeout: 60000 });
    await page.reload();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await expect(player).toHaveAttribute("src", original);
    await expect
      .poll(() => player.evaluate((e: HTMLVideoElement) => e.videoWidth))
      .toBe(288);
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByText("Prompt for shot 1", { exact: true }).press("Enter");
    const submitted = page.getByText(longPrompt, { exact: true });
    await expect(submitted).toBeVisible();
    expect(await submitted.innerText()).toBe(longPrompt);
    expect(
      await submitted.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    expect(await (await page.request.get(mediaUrl)).body()).toEqual(before);
    expect(generator.submissions).toHaveLength(2);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
