import { desktop } from "../tests/desktop.ts";
import { backend } from "../server/generator.ts";
import { test, expect, chromium, type Browser } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { generateFilm, startStudio } from "../tests/studio.ts";
import {
  audioPeaks,
  planCyclist,
  playFilm,
  selectTake,
} from "../tests/cyclist.ts";
import type { FilmState } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";

test("unattended mixed cyclist film, selective retake and assembly-only restore", async ({
  request,
}, info) => {
  const hour = 60 * 60 * 1000;
  test.setTimeout(10 * hour);
  const out = process.env.FILMMAKER_QUALIFICATION_DIR || info.outputPath("run");
  await mkdir(out, { recursive: true });
  const write = (name: string, value: unknown) =>
    writeFile(path.join(out, name), JSON.stringify(value, null, 2));
  const studio = await startStudio(path.join(out, "library"), backend);
  const launch = () =>
    chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL });
  let browser: Browser | undefined;
  try {
    browser = await launch();
    let page = await browser.newPage({
      viewport: desktop,
    });
    await write("planner-proposal.json", await planCyclist(page, studio.url));
    const url = page.url(),
      id = new URL(url).searchParams.get("project");
    const endpoint = `${studio.url}/api/projects/${id}`;
    const state = async (): Promise<FilmState> =>
      (await request.get(`${endpoint}/films`)).json();
    const takes = async (): Promise<Take[]> =>
      (await request.get(`${endpoint}/takes`)).json();
    const media = async (url: string) => (await request.get(url)).body();
    const awaitCut = async (previous?: number) => {
      await expect
        .poll(
          async () => {
            const film = await state();
            if (film.latest?.status === "failed")
              throw Error(film.latest.error);
            if (film.progress?.some((t) => t.status === "review"))
              throw Error(JSON.stringify(film.progress));
            return !!film.current && film.current.id !== previous;
          },
          { timeout: 4 * hour, intervals: [1000, 5000, 15000] },
        )
        .toBe(true);
      const cut = (await state()).current;
      if (!cut) throw Error("Missing finished cut");
      return cut;
    };
    const hardware = await (
      await request.get(`${backend}/system_stats`)
    ).json();
    await write("hardware.json", {
      devices: hardware.devices,
      comfy: hardware.system.comfyui_version,
      python: hardware.system.python_version,
      pytorch: hardware.system.pytorch_version,
      node: process.version,
      browser: browser.version(),
    });
    await generateFilm(page);
    await expect(page.getByRole("region", { name: "Film job" })).toBeVisible();
    const start = new Date().toISOString();
    await browser.close();
    await write("browser-closed.json", { start, id });
    const initial = await awaitCut();
    const reopen = new Date().toISOString();
    browser = await launch();
    page = await browser.newPage({ viewport: desktop });
    await page.goto(url);
    await playFilm(page);
    const peaks = await audioPeaks(page);
    expect(peaks[0]).toBeLessThan(0.001);
    expect(peaks[1]).toBeLessThan(0.001);
    expect(peaks[2]).toBeGreaterThan(0.001);
    const first = await media(`${studio.url}/api/films/${initial.id}/media`);
    await writeFile(path.join(out, "first-cut.mp4"), first);
    await write("first-cut.json", initial);
    await page.getByRole("button", { name: /^3\./ }).click();
    await page
      .getByLabel("Selected shot preview")
      .evaluate(async (v: HTMLVideoElement) => {
        v.muted = true;
        await v.play();
        v.pause();
        await new Promise<void>((resolve) => {
          v.addEventListener("seeked", () => resolve(), { once: true });
          v.currentTime = 4;
        });
      });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: path.join(out, "production.png") });
    const independent = `${studio.url}/api/takes/${initial.takeIds[2]}/media`;
    const hash = (bytes: Buffer) =>
      createHash("sha256").update(bytes).digest("hex");
    const originalH3 = hash(await media(independent));
    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByLabel("Retake shot 1", { exact: true }).check();
    await page.getByLabel("Retake seed").selectOption("fresh");
    await page.getByRole("button", { name: "Render 1 marked shot" }).click();
    await expect(page.getByText("Retakes ready to compare")).toBeVisible({
      timeout: 2 * hour,
    });
    const candidate = (await state()).candidates?.[
      initial.board.shots[0].id
    ]?.find((t) => t.id !== initial.takeIds[0]);
    if (!candidate) throw Error("Missing alternative approach");
    await selectTake(page, candidate.id);
    const effects = page.getByRole("region", {
      name: "Affected continuations",
    });
    await expect(effects).toContainText("Shot 2");
    await expect(effects).not.toContainText("Shot 3");
    await write("affected.json", { message: await effects.innerText() });
    await effects
      .getByRole("button", { name: "Regenerate affected continuations" })
      .click();
    const revised = await awaitCut(initial.id);
    expect(revised.takeIds[0]).toBe(candidate.id);
    expect(revised.takeIds[1]).not.toBe(initial.takeIds[1]);
    expect(revised.takeIds[2]).toBe(initial.takeIds[2]);
    expect(hash(await media(independent))).toBe(originalH3);
    await expect(page.getByLabel("Film player")).toHaveAttribute(
      "src",
      `/api/films/${revised.id}/media`,
    );
    await playFilm(page);
    await writeFile(
      path.join(out, "revised-cut.mp4"),
      await media(`${studio.url}/api/films/${revised.id}/media`),
    );
    await write("revised-cut.json", revised);
    const submitted = (await takes()).map((t) => t.submission?.promptId).sort();
    expect(submitted).toHaveLength(5);
    expect(submitted.every(Boolean)).toBe(true);
    expect(new Set(submitted).size).toBe(5);
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await selectTake(page, initial.takeIds[0]);
    await effects
      .getByRole("button", { name: "Keep existing continuations" })
      .click();
    const back = await awaitCut(revised.id);
    await expect(page.getByLabel("Film player")).toHaveAttribute(
      "src",
      `/api/films/${back.id}/media`,
    );
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page
      .getByLabel("Review shot")
      .selectOption(initial.board.shots[1].id);
    await selectTake(page, initial.takeIds[1]);
    const restored = await awaitCut(back.id);
    await expect(page.getByLabel("Film player")).toHaveAttribute(
      "src",
      `/api/films/${restored.id}/media`,
    );
    await playFilm(page);
    expect(restored.takeIds).toEqual(initial.takeIds);
    const all = await takes();
    expect(all.map((t) => t.submission?.promptId).sort()).toEqual(submitted);
    const restoredBytes = await media(
      `${studio.url}/api/films/${restored.id}/media`,
    );
    await writeFile(path.join(out, "restored-cut.mp4"), restoredBytes);
    await write("restored-cut.json", restored);
    await write("takes.json", all);
    await write("results.json", {
      start,
      reopen,
      finished: new Date().toISOString(),
      peaks,
      independentSha256: originalH3,
      firstSha256: hash(first),
      restoredSha256: hash(restoredBytes),
      submitted,
    });
  } finally {
    try {
      await browser?.close();
    } finally {
      await studio.stop();
    }
  }
});
