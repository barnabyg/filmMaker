import { desktopViewports } from "./desktop.ts";
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import type { Cut } from "../shared/film.ts";
import { writeFile, readFile } from "node:fs/promises";
import { startGenerator } from "./generator.ts";
import {
  openStandaloneTestRender,
  generateFilm,
  startStudio,
} from "./studio.ts";

async function firstCut(
  page: Page,
  url: string,
  prompts = ["Silent red light", "Blue bell rings"],
) {
  await page.goto(url);
  await page.getByLabel("Project name").fill("Take comparisons");
  await page.getByLabel("Full H3 takes").uncheck();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await page.getByLabel("Project workflow").selectOption("wan-text@1");
  for (const prompt of prompts) {
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    await page.getByLabel("Render prompt", { exact: true }).fill(prompt);
  }
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await generateFilm(page);
  await page
    .getByRole("button", { name: "Review & export", exact: true })
    .click();
  await expect(page.getByLabel("Film player")).toBeVisible({ timeout: 60000 });
}

test("preview corrections compares a saved prompt with the selected takes and replaces just one of four", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("backend"));
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await firstCut(page, studio.url, [
      "Silent red light",
      "Blue bell rings",
      "Train arrives",
      "Train departs",
    ]);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const id = new URL(page.url()).searchParams.get("project");
    const endpoint = `${studio.url}/api/projects/${id}/films`;
    const current = async (): Promise<Cut> =>
      (await (await page.request.get(endpoint)).json()).current;
    const hash = async (path: string) => {
      const response = await page.request.get(studio.url + path);
      expect(response.ok()).toBeTruthy();
      return createHash("sha256")
        .update(await response.body())
        .digest("hex");
    };
    const initial = await current();
    const unchanged = async (cut: Cut) =>
      Promise.all(
        [0, 1, 3].map(async (i) => {
          const take = cut.takeIds[i];
          return [take, await hash(`/api/takes/${take}/media`)];
        }),
      );
    const originals = await unchanged(initial);
    const film = `/api/films/${initial.id}/media`;
    const originalFilm = await hash(film);
    await button("Storyboard").click();
    await page.getByRole("button", { name: /^3\. Train arrives/ }).click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Train arrives at the west platform");
    await button("Save storyboard").click();
    await button("Render").click();
    await expect(button("Preview corrections")).toBeEnabled();
    await button("Preview corrections").click();
    const plan = page.getByRole("region", { name: "Correction preview" });
    await expect(plan).toBeFocused();
    await expect(plan.getByRole("listitem").first()).toBeInViewport({
      ratio: 1,
    });
    await expect(button("Apply corrections")).toBeInViewport({ ratio: 1 });
    await expect(plan.getByRole("listitem")).toHaveText([
      /Shot 1.*Reuse/,
      /Shot 2.*Reuse/,
      /Shot 3.*Render.*prompt/i,
      /Shot 4.*Reuse/,
    ]);
    expect(generator.submissions).toHaveLength(4);
    await button("Apply corrections").click();
    await button("Review & export").click();
    await expect(page.getByLabel("Film player")).not.toHaveAttribute(
      "src",
      film,
      { timeout: 60000 },
    );
    const corrected = await current();
    expect(generator.submissions).toHaveLength(5);
    expect(generator.submissions[4]["5"].inputs.text).toBe(
      "Train arrives at the west platform",
    );
    expect(generator.submissions[4]["10"].inputs.noise_seed).toBe(
      generator.submissions[2]["10"].inputs.noise_seed,
    );
    expect(await unchanged(corrected)).toEqual(originals);
    await expect(
      page.getByRole("link", { name: "Play previous cut" }),
    ).toHaveAttribute("href", film);
    await page.getByText("Earlier cuts", { exact: true }).click();
    await page.getByLabel("Compare with").selectOption(String(initial.id));
    await expect(
      page.getByText(`Cut ${corrected.id} still depends on this cut.`, {
        exact: false,
      }),
    ).toBeVisible();
    await expect(button(`Remove cut ${initial.id}`)).toHaveCount(0);
    const remove = await page.request.post(endpoint, {
      data: { action: "remove-cut", cutId: initial.id },
    });
    expect(remove.status()).toBe(400);
    await page.getByText("Earlier cuts", { exact: true }).click();
    expect(await hash(film)).toBe(originalFilm);
    expect(corrected.takeIds[2]).not.toBe(initial.takeIds[2]);
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page
      .getByLabel("Review shot")
      .selectOption(initial.board.shots[2].id);
    await page.getByLabel("Review take").selectOption(initial.takeIds[2]);
    await button("Use this take").click();
    await expect
      .poll(async () => (await current()).takeIds, { timeout: 60000 })
      .toEqual(initial.takeIds);
    await button("Render").click();
    await button("Preview corrections").click();
    await expect(plan.getByRole("listitem").nth(2)).toHaveText(
      /Shot 3.*Render.*prompt/i,
    );
    await button("Storyboard").click();
    await button("Lock shot").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 3",
    );
    await button("Review & export").click();
    await page.getByRole("tab", { name: "Retakes" }).click();
    await expect(
      page.getByLabel("Retake shot 3", { exact: true }),
    ).toBeDisabled();
    const selected = await current();
    const stale = await page.request.post(endpoint, {
      data: {
        action: "correct",
        cutId: selected.id,
        revision: 2,
        seed: "same",
      },
    });
    expect(stale.status()).toBe(409);
    const locked = await page.request.post(endpoint, {
      data: {
        action: "retake",
        shotIds: [initial.board.shots[2].id],
        cutId: selected.id,
        selection: "automatic",
        seed: "fresh",
      },
    });
    expect(locked.ok()).toBeFalsy();
    expect(generator.submissions).toHaveLength(5);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("a filmmaker editing shot 1 can compare retakes of only the marked shots in the current cut", async ({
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
    await firstCut(page, studio.url, [
      "Silent red light",
      "Blue bell rings",
      "Train arrives",
    ]);
    const player = page.getByLabel("Film player");
    const original = await player.getAttribute("src");
    if (!original) throw Error("Missing first cut");

    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Train departs");
    await page.getByLabel("Include shot 4 in batch").check();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await page.getByRole("tab", { name: "Retakes" }).click();
    await expect(
      page.getByRole("button", { name: "Render 0 marked shots" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByRole("button", { name: /^1\. Silent red light/ }).click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Signal turns green");
    const shotTwo = page.getByLabel("Include shot 2 in batch");
    await shotTwo.check();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await page.getByLabel("Retake shot 2", { exact: true }).uncheck();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await expect(shotTwo).not.toBeChecked();
    await shotTwo.check();
    await page.getByLabel("Include shot 3 in batch").check();
    await expect(
      page.getByRole("heading", { name: "Shot 1 · Signal turns green" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await page
      .getByLabel("After batch succeeds")
      .selectOption({ label: "Compare first" });
    await page.getByRole("button", { name: "Render 2 marked shots" }).click();
    await expect(page.getByText("Retakes ready to compare")).toBeVisible({
      timeout: 60000,
    });

    const review = page.getByLabel("Review shot");
    const takes = page.getByLabel("Review take").getByRole("option");
    await review.selectOption({ label: "1. Silent red light" });
    await expect(takes).toHaveCount(1);
    await review.selectOption({ label: "2. Blue bell rings" });
    await expect(takes).toHaveCount(2);
    await review.selectOption({ label: "3. Train arrives" });
    await expect(takes).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Loop join" })).toBeEnabled();
    await expect(player).toHaveAttribute("src", original);
    await player.evaluate((video: HTMLVideoElement) => video.play());
    await expect
      .poll(() =>
        player.evaluate((video: HTMLVideoElement) => video.currentTime),
      )
      .toBeGreaterThan(0.1);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("a same-seed retake stays available for comparison without replacing the film", async ({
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
    await firstCut(page, studio.url);
    const player = page.getByLabel("Film player");
    const original = await player.getAttribute("src");
    if (!original) throw Error("Missing first cut");
    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByLabel("Retake shot 2", { exact: true }).check();
    await page.getByRole("button", { name: "Render 1 marked shot" }).click();
    await expect(page.getByText("Retakes ready to compare")).toBeVisible({
      timeout: 60000,
    });
    expect(generator.submissions).toHaveLength(3);
    expect(generator.submissions[2]["5"].inputs.text).toBe("Blue bell rings");
    expect(generator.submissions[2]["10"].inputs.noise_seed).toEqual(
      generator.submissions[1]["10"].inputs.noise_seed,
    );
    await expect(player).toHaveAttribute("src", original);
    await page.reload();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await expect(page.getByText("Retakes ready to compare")).toBeVisible();
    await page
      .getByLabel("Review shot")
      .selectOption({ label: "2. Blue bell rings" });
    const candidate = page.getByLabel("Review take");
    await expect(candidate.locator("option")).toHaveCount(2);
    const preview = page.getByLabel("Take comparison player");
    await expect(preview).toBeVisible();
    await preview.evaluate((el: HTMLVideoElement) => {
      el.currentTime = 0.375;
    });
    const inCut = await candidate.inputValue();
    await candidate.selectOption({ index: 1 });
    await expect
      .poll(() => preview.evaluate((el: HTMLVideoElement) => el.currentTime))
      .toBeCloseTo(0.375, 2);
    const selected = await candidate.inputValue();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByRole("button", { name: /^2\. Blue bell rings/ }).click();
    await expect(page.getByLabel("Selected shot preview")).toHaveAttribute(
      "src",
      `/api/takes/${inCut}/media`,
    );
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await expect(candidate).toHaveValue(selected);
    await expect(player).toHaveAttribute("src", original);
    await page.getByRole("button", { name: "Loop join" }).click();
    const redSource = await preview.getAttribute("src");
    await expect(preview).not.toHaveAttribute("src", redSource ?? "");
    await expect(preview).toHaveAttribute("src", redSource ?? "");
    await page.getByRole("button", { name: "Stop looping" }).click();
    await page.getByRole("button", { name: "Use this take" }).click();
    await expect(player).not.toHaveAttribute("src", original, {
      timeout: 60000,
    });
    expect(generator.submissions).toHaveLength(3);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("an automatically accepted batch can be trimmed, reordered and restored with no further renders", async ({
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
    const marker = info.outputPath("marker.mp4");
    execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=blue:s=160x96:r=16:d=1,drawbox=color=lime:t=fill:enable='eq(n,0)'",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        marker,
      ],
      { timeout: 60000 },
    );
    generator.outputOverrides.set(2, await readFile(marker));
    await firstCut(page, studio.url);
    const film = page.getByLabel("Film player");
    async function frameColors() {
      const src = await film.getAttribute("src");
      if (!src) throw Error("Missing film URL");
      const bytes = await (
        await page.request.get(new URL(src, page.url()).href)
      ).body();
      const file = info.outputPath("export.mp4");
      await writeFile(file, bytes);
      const frames = execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-i",
          file,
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
      const colors = [];
      for (let i = 0; i < frames.length; i += 3)
        colors.push(
          frames[i] > 200
            ? "R"
            : frames[i + 2] > 200
              ? "B"
              : frames[i + 1] > 200
                ? "G"
                : "?",
        );
      return colors.join("");
    }
    expect(await frameColors()).toBe(`${"R".repeat(16)}G${"B".repeat(15)}`);
    let previous = await film.getAttribute("src");
    async function nextCut() {
      await expect(film).not.toHaveAttribute("src", previous ?? "", {
        timeout: 60000,
      });
      previous = await film.getAttribute("src");
    }
    await film.evaluate((el: HTMLVideoElement) => {
      el.currentTime = 1.25;
    });
    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByRole("button", { name: "Select shot at playhead" }).click();
    await expect(
      page.getByLabel("Retake shot 2", { exact: true }),
    ).toBeChecked();
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await expect
      .poll(() =>
        page
          .getByLabel("Take comparison player")
          .evaluate((el: HTMLVideoElement) => el.currentTime),
      )
      .toBeCloseTo(0.25, 2);
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Include shot 1 in batch", { exact: true }).check();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByLabel("Retake seed").selectOption("fresh");
    await page.getByLabel("After batch succeeds").selectOption("automatic");
    generator.outputOverrides.set(4, generator.media);
    await page.getByRole("button", { name: "Render 2 marked shots" }).click();
    await nextCut();
    expect(await frameColors()).toBe("R".repeat(32));
    expect(generator.submissions).toHaveLength(4);
    for (const n of [0, 1])
      expect(generator.submissions[n + 2]["10"].inputs.noise_seed).not.toBe(
        generator.submissions[n]["10"].inputs.noise_seed,
      );
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page
      .getByLabel("Review shot")
      .selectOption({ label: "2. Blue bell rings" });
    await page.getByLabel("Review take").selectOption({ index: 0 });
    await page.getByRole("button", { name: "Use this take" }).click();
    await nextCut();
    expect(await frameColors()).toBe(`${"R".repeat(16)}G${"B".repeat(15)}`);
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page
      .getByLabel("Review shot")
      .selectOption({ label: "2. Blue bell rings" });
    await page.getByLabel("Trim start (frames)").fill("1");
    await page.getByRole("button", { name: "Apply trims" }).click();
    await nextCut();
    expect(await frameColors()).toBe("R".repeat(16) + "B".repeat(15));
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page
      .getByLabel("Review shot")
      .selectOption({ label: "2. Blue bell rings" });
    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByRole("button", { name: "Move up", exact: true }).click();
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await nextCut();
    expect(await frameColors()).toBe("B".repeat(15) + "R".repeat(16));
    expect(generator.submissions).toHaveLength(4);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("a failed automatic batch retains the playable cut and its successful candidate", async ({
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
    await firstCut(page, studio.url);
    const original = await page.getByLabel("Film player").getAttribute("src");
    if (!original) throw Error("Missing initial cut");
    const media = new URL(original, page.url()).href;
    const bytes = await (await page.request.get(media)).body();
    generator.outputOverrides.set(4, Buffer.from("failed transfer"));
    await page.getByRole("tab", { name: "Retakes" }).click();
    for (const n of [1, 2])
      await page.getByLabel(`Retake shot ${n}`, { exact: true }).check();
    await page.getByLabel("After batch succeeds").selectOption("automatic");
    await page.getByRole("button", { name: "Render 2 marked shots" }).click();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await expect(page.getByText(/Film failed · Shot 2/)).toBeVisible({
      timeout: 60000,
    });
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await expect(page.getByLabel("Film player")).toHaveAttribute(
      "src",
      original,
    );
    await page
      .getByLabel("Film player")
      .evaluate((v: HTMLVideoElement) => v.play());
    await expect
      .poll(() =>
        page
          .getByLabel("Film player")
          .evaluate((v: HTMLVideoElement) => v.currentTime),
      )
      .toBeGreaterThan(0);
    expect(await (await page.request.get(media)).body()).toEqual(bytes);
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await expect(page.getByLabel("Review take").locator("option")).toHaveCount(
      2,
    );
    await page
      .getByLabel("Review shot")
      .selectOption({ label: "2. Blue bell rings" });
    await expect(page.getByLabel("Review take").locator("option")).toHaveCount(
      1,
    );
    expect(generator.submissions).toHaveLength(4);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("a saved lock and reorder survives an ambiguous replacement and rechecking its original submission", async ({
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
    await firstCut(page, studio.url);
    const id = new URL(page.url()).searchParams.get("project");
    const endpoint = `${studio.url}/api/projects/${id}`;
    const state = async () =>
      (await (await page.request.get(`${endpoint}/films`)).json()).current;
    const initial = await state();
    generator.faults.dropResponse = true;
    generator.faults.unavailableQueue = true;
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Include shot 1 in batch", { exact: true }).check();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByLabel("After batch succeeds").selectOption("automatic");
    await page.getByRole("button", { name: "Render 1 marked shot" }).click();
    await expect.poll(() => generator.submissions.length).toBe(3);
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByRole("button", { name: /^2\. Blue bell rings/ }).click();
    await page.getByRole("button", { name: "Move up" }).click();
    await page.getByRole("button", { name: "Lock shot", exact: true }).click();
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await expect(page.getByText(/Cut \d+ · storyboard revision 2/)).toBeVisible(
      { timeout: 30000 },
    );
    const edited = await state();
    expect(edited.takeIds).toEqual([...initial.takeIds].reverse());
    await openStandaloneTestRender(page);
    await page
      .getByRole("button", { name: "Take 3 · review", exact: true })
      .click();
    generator.faults.dropResponse = false;
    generator.faults.revealHistory = true;
    await page.getByRole("button", { name: "Recheck generator" }).click();
    await expect
      .poll(
        async () => {
          const cut = await state();
          return (
            cut.board.revision === 2 &&
            cut.takeIds[1] !== initial.takeIds[0] &&
            cut.takeIds[0] === initial.takeIds[1]
          );
        },
        { timeout: 30000 },
      )
      .toBeTruthy();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await expect(page.getByLabel("Film player")).toBeVisible();
    expect(generator.submissions).toHaveLength(3);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("a standalone test take plays without changing the storyboard or current cut", async ({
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
    await firstCut(page, studio.url);
    const firstShot = page.getByRole("button", {
      name: /^1\. Silent red light/,
    });
    const secondShot = page.getByRole("button", {
      name: /^2\. Blue bell rings/,
    });
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await firstShot.click();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await page.getByRole("tab", { name: "Retakes" }).click();
    const marked = page.getByLabel("Retake shot 2", { exact: true });
    await marked.check();
    const film = page.getByLabel("Film player");
    const original = await film.getAttribute("src");
    if (!original) throw Error("Missing completed cut");
    const workbench = page.getByText("Test render", { exact: true });
    await expect(workbench).toBeVisible();
    await workbench.focus();
    await page.keyboard.press("Enter");
    await page
      .getByLabel("Workflow", { exact: true })
      .selectOption("wan-text@1");
    await page
      .getByLabel("Shot prompt", { exact: true })
      .fill("A kite over the sea");
    await page.getByLabel("Seed", { exact: true }).fill("877");
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("button", { name: "Render test take" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    const monitor = page.getByRole("region", { name: "Take monitor" });
    await expect(
      monitor.getByText("A kite over the sea", { exact: true }),
    ).toBeVisible();
    await expect(monitor.getByText("877", { exact: true })).toBeVisible();
    const player = monitor.getByLabel("Take player");
    await player.evaluate(async (el: HTMLVideoElement) => {
      el.muted = true;
      await el.play();
    });
    await expect
      .poll(() => player.evaluate((el: HTMLVideoElement) => el.currentTime))
      .toBeGreaterThan(0);
    await workbench.press("Space");
    await expect(monitor).toBeHidden();
    expect(
      await page
        .getByLabel("Take player", { exact: true })
        .evaluate((el: HTMLVideoElement) => el.paused),
    ).toBe(true);
    await expect(workbench).toBeFocused();
    await expect(film).toBeVisible();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
      "Silent red light",
    );
    await expect(firstShot).toHaveAttribute("aria-pressed", "true");
    await expect(secondShot).toBeVisible();
    await expect(page.getByRole("button", { name: /^\d+\. / })).toHaveCount(2);
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await expect(marked).toBeChecked();
    await expect(
      page.getByLabel("Retake shot 1", { exact: true }),
    ).not.toBeChecked();
    await expect(
      page.getByRole("status", { name: "Storyboard status" }),
    ).toHaveText("Saved revision 1");
    await expect(film).toHaveAttribute("src", original);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("film format settings stay reachable before the first cut and focus invalid fields in review", async ({
  page,
}, info) => {
  const gen = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), gen.url);
  try {
    await page.goto(studio.url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Project name").fill("Train");
    await page.getByLabel("Full H3 takes").uncheck();
    await button("Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await button("Add shot").click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Train arrives");
    const settings = page.getByText("Film format", { exact: true });
    await expect(settings).toBeInViewport({ ratio: 1 });
    await settings.press("Enter");
    const rate = page.getByLabel("Film frame rate");
    await rate.fill("24");
    await button("Review & export").click();
    await expect(page.getByText(/No cut yet/)).toBeInViewport({ ratio: 1 });
    await expect(rate).toHaveValue("24");
    await rate.fill("121");
    await settings.press("Enter");
    await button("Check storyboard").click();
    await page
      .getByRole("link", { name: /Use a whole frame rate/ })
      .press("Enter");
    await expect(rate).toBeFocused();
    await expect(rate).toBeInViewport({ ratio: 1 });
    await expect(button("Review & export")).toHaveAttribute(
      "aria-current",
      "step",
    );
    await rate.fill("30");
    await button("Storyboard").click();
    await expect(rate).toHaveValue("30");
    expect(gen.submissions).toHaveLength(0);
  } finally {
    await studio.stop();
    await gen.stop();
  }
});

test("keyboard review of a long list keeps the cut and marked-shot actions in reach", async ({
  page,
}, info) => {
  const gen = await startGenerator(info.outputPath("backend"), false, true);
  gen.release();
  const studio = await startStudio(info.outputPath("library"), gen.url);
  try {
    await firstCut(
      page,
      studio.url,
      Array.from(
        { length: 8 },
        (_, i) =>
          `Scene ${i} ${"Train passing through the station. ".repeat(6)}`,
      ),
    );
    const last = page.getByLabel("Retake shot 8", { exact: true });
    for (const viewport of desktopViewports) {
      await page.setViewportSize(viewport);
      const tab = (name: string) =>
        page.getByRole("tab", { name, exact: true });
      await tab("Export").click();
      await expect(
        page.getByText("Film format", { exact: true }),
      ).toBeInViewport({ ratio: 1 });
      await tab("Picture").click();
      await expect(
        page.getByRole("button", { name: "Inspect picture" }),
      ).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("ArrowRight");
      await expect(tab("Audio")).toBeFocused();
      await expect(
        page.getByRole("button", { name: "Check audio" }),
      ).toBeInViewport({ ratio: 1 });
      await expect(page.getByLabel("Review take")).toBeHidden();
      await tab("Repairs").click();
      await expect(
        page.getByRole("button", { name: "Check and repair" }),
      ).toBeInViewport({ ratio: 1 });
      await tab("Retakes").click();
      await page.getByRole("button", { name: /^Go to 2\./ }).click();
      await expect
        .poll(() =>
          page
            .getByLabel("Film player")
            .evaluate((video: HTMLVideoElement) => video.currentTime),
        )
        .toBeCloseTo(1);
      const first = page.getByLabel("Retake shot 1", { exact: true });
      await expect(first).toBeVisible();
      await first.focus();
      for (let i = 1; i < 8; i++) await page.keyboard.press("Tab");
      await expect(last).toBeFocused();
      await expect(last).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Space");
      await expect(last).toBeChecked();
      await page.screenshot({
        path: info.outputPath(
          `review-${viewport.width}x${viewport.height}.png`,
        ),
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(viewport.width);
      for (const control of [
        page.getByLabel("Film player"),
        page.getByRole("link", { name: "Download film" }),
        page.getByRole("button", { name: "Render 1 marked shot" }),
      ])
        await expect(control).toBeInViewport({ ratio: 1 });
      await tab("Compare & trim").click();
      await page.screenshot({
        path: info.outputPath(
          `compare-${viewport.width}x${viewport.height}.png`,
        ),
      });
      await expect(page.getByLabel("Review take")).toBeInViewport({
        ratio: 1,
      });
      await expect(
        page.getByRole("button", { name: "Apply trims" }),
      ).toBeInViewport({ ratio: 1 });
      await expect(last).toBeHidden();
      await tab("Retakes").click();
      await expect(last).toBeChecked();
      await last.focus();
      expect(
        await page.evaluate(() => document.documentElement.scrollHeight),
      ).toBe(viewport.height);
      await page.keyboard.press("Space");
      await tab("Export").click();
      await page.getByText("Film format", { exact: true }).click();
      const rate = page.getByLabel("Film frame rate");
      await rate.fill("121");
      await tab("Audio").click();
      await page.getByRole("button", { name: "Check storyboard" }).click();
      await page.getByRole("link", { name: /Use a whole frame rate/ }).click();
      await expect(tab("Export")).toHaveAttribute("aria-selected", "true");
      await expect(rate).toBeFocused();
      await rate.fill("16");
      await page.getByText("Film format", { exact: true }).click();
    }
  } finally {
    await studio.stop();
    await gen.stop();
  }
});
