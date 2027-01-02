import { desktop } from "../tests/desktop.ts";
import { chromium, expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { pendingPromotion, type FilmState, type Cut } from "../shared/film.ts";
import { inspectMedia } from "../server/media.ts";
import type { WorkflowGraph } from "../server/generator.ts";
import type { Take } from "../shared/types.ts";
import { submittedReferences } from "./h3-pairs.ts";

export async function withBrowser<T>(run: (page: Page) => Promise<T>) {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL,
  });
  try {
    const page = await browser.newPage({ viewport: desktop });
    page.setDefaultTimeout(60000);
    return await run(page);
  } finally {
    await browser.close();
  }
}

export async function submitFilm(page: Page, name: string, timeout = 600000) {
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith("/films") && r.request().method() === "POST",
      { timeout },
    ),
    page.getByRole("button", { name, exact: true }).click(),
  ]);
  if (!response.ok()) throw Error(await response.text());
  const { latest }: FilmState = await response.json();
  if (!latest) throw Error("No film job received");
  return latest;
}

// Hardware studies and recovery fixtures exercise the legacy first-cut API.
// Create only offers storyboard proposals, so submit the saved brief directly.
export async function submitFirstCut(
  page: Page,
  flags: {
    direct?: boolean;
    reviewDraft?: boolean;
    review?: boolean;
    automatic?: boolean;
    ceiling?: number;
    preset?: "wide" | "wide-large";
    timeoutMs?: number;
  } = {},
) {
  const { preset = "wide-large", timeoutMs = 600000, ...mode } = flags;
  const url = new URL(page.url());
  const project = `${url.origin}/api/projects/${url.searchParams.get("project")}`;
  const format = page.getByText("Film format", { exact: true });
  const quality = page.getByLabel("Generation quality");
  if (!(await quality.isVisible())) await format.click();
  const current = await quality.inputValue();
  if (current === "wide" || current === "portrait")
    await quality.selectOption(current === "wide" ? preset : "portrait-large");
  const fps = Number(await page.getByLabel("Film frame rate").inputValue());
  const status = page.getByLabel("Storyboard status");
  await expect(status).toHaveText(/Saved revision|Unsaved changes/);
  if ((await status.innerText()) === "Unsaved changes") {
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await expect(status).toHaveText(/Saved revision/);
  }
  const board = await (await page.request.get(`${project}/storyboard`)).json();
  const response = await page.request.post(`${project}/films`, {
    data: { ...board, action: "first-cut", ...mode, settings: { fps } },
    timeout: timeoutMs,
  });
  if (!response.ok()) throw Error(await response.text());
  const { latest }: FilmState = await response.json();
  if (!latest) throw Error("No film job received");
  await page.reload();
  await page.getByRole("button", { name: "Render", exact: true }).click();
  return latest;
}

export async function firstCut(
  url: string,
  name: string,
  scenario: string,
  mode: "Draft for approval" | "Final now",
  options: {
    timeoutMs?: number;
    runtime?: number;
    format?: { preset: "wide" | "wide-large"; width: number; height: number };
  } = {},
) {
  return withBrowser(async (page) => {
    await page.goto(url);
    await page.getByLabel("Project name").fill(name);
    await page.getByLabel("Full H3 takes").uncheck();
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByLabel("Scenario").fill(scenario);
    if (options.runtime !== undefined)
      await page.getByLabel("Target runtime").fill(String(options.runtime));
    const job = await submitFirstCut(page, {
      direct: mode === "Final now",
      reviewDraft: mode === "Draft for approval",
      preset: options.format?.preset,
      timeoutMs: options.timeoutMs,
    });
    if (options.format) {
      const { width, height } = options.format;
      expect(job.target ?? job.settings).toMatchObject({ width, height });
    }
    return job;
  });
}

export async function get<T>(url: string): Promise<T> {
  const r = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw Error(await r.text());
  return r.json();
}

export async function waitForFilm(
  projectUrl: string,
  timeoutMs: number,
  observe?: (latest: Cut) => Promise<void>,
) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { latest } = await get<FilmState>(`${projectUrl}/films`);
    if (!latest) throw Error("Film job missing");
    await observe?.(latest);
    if (
      (!pendingPromotion(latest) &&
        !["preparing", "rendering", "assembling"].includes(latest.status)) ||
      latest.pauseRequested
    )
      return latest;
    await sleep(Math.min(2000, Math.max(0, deadline - Date.now())));
  }
  throw Error("Film timed out. Check the generator before retrying.");
}

export async function exportCut(
  page: Page,
  cutId: number,
  pass: "draft" | "final",
  file: string,
  seconds: number,
  width: number,
  height: number,
  fps: number,
  sound: "required" | "advisory" = "required",
) {
  const video = page.getByLabel(
    pass === "draft" ? "Draft player" : "Film player",
  );
  await expect(video).toHaveAttribute("src", `/api/films/${cutId}/media`, {
    timeout: 60000,
  });
  await video.evaluate(async (v: HTMLVideoElement) => {
    await v.play();
  });
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
      timeout: 30000,
    })
    .toBeGreaterThan(0);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page
      .getByRole("link", {
        name: pass === "draft" ? "Download draft" : "Download film",
        exact: true,
      })
      .click(),
  ]);
  await download.saveAs(file);
  const media = await inspectMedia(file);
  expect(media).toMatchObject({
    width,
    height,
    fps,
    streams: ["video", "audio"],
  });
  expect(Math.abs((media.frames ?? 0) - seconds * fps)).toBeLessThanOrEqual(1);
  expect(Math.abs(media.duration - seconds)).toBeLessThanOrEqual(1 / fps);
  const peakDb = await video
    .evaluate(async (v: HTMLVideoElement) => {
      const context = new AudioContext();
      try {
        const track = await context.decodeAudioData(
          await (await fetch(v.currentSrc)).arrayBuffer(),
        );
        let peak = 0;
        for (let channel = 0; channel < track.numberOfChannels; channel++)
          for (const sample of track.getChannelData(channel))
            peak = Math.max(peak, Math.abs(sample));
        return 20 * Math.log10(peak);
      } finally {
        await context.close();
      }
    })
    .catch((error) => {
      if (sound === "required") throw error;
      return null;
    });
  // Use the same audibility floor as the H3 hardware qualification.
  const audible = peakDb === null ? null : peakDb > -50;
  if (sound === "required" && !audible)
    throw Error("Missing or silent soundtrack (peak at or below -50 dBFS).");
  return {
    media,
    peakDb,
    audible,
    audioWarning:
      audible === null
        ? "Web Audio peak analysis unavailable."
        : !audible
          ? "Possibly silent soundtrack (peak at or below -50 dBFS)."
          : undefined,
    sha256: createHash("sha256")
      .update(await readFile(file))
      .digest("hex"),
    deliveredSeconds: (media.frames ?? 0) / fps,
  };
}

export async function h3Submission(page: Page, backend: string, take: Take) {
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
