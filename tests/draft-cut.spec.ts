import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import type { Cut } from "../shared/film.ts";
import { blankShot } from "../shared/storyboard.ts";
import { startGenerator } from "./generator.ts";
import { footage } from "./footage.ts";
import { startStudio, restartInGenerate } from "./studio.ts";

async function savedFilm(page: Page, url: string, legacyMixed = false) {
  const { id } = await (
    await page.request.post(`${url}/api/projects`, { data: { name: "Fog" } })
  ).json();
  const endpoint = `${url}/api/projects/${id}`;
  const image = await (
    await page.request.post(`${endpoint}/images?name=rider.png`, {
      headers: { "Content-Type": "application/octet-stream" },
      data: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPSkAAAAASUVORK5CYII=",
        "base64",
      ),
    })
  ).json();
  const storyboard = `${endpoint}/storyboard`;
  const board = await (await page.request.get(storyboard)).json();
  const saved = await page.request.post(storyboard, {
    data: {
      ...board,
      filmPreset: legacyMixed ? undefined : "wide-large",
      shots: ["enters", "leaves"].map((action, i) =>
        legacyMixed && !i
          ? { ...blankShot(), profile: "wan-text@1", prompt: "Fog descends." }
          : {
              ...blankShot(),
              duration: 4,
              profile: "h3-ref2va@1",
              prompt: `<Picture 1> ${action}.`,
              inputs: {
                references: [{ role: "Character", imageId: image.id }],
              },
            },
      ),
    },
  });
  expect(saved.ok()).toBeTruthy();
  await page.goto(`${url}?project=${id}`);
  await page.getByRole("button", { name: "Generate", exact: true }).click();
  return endpoint;
}

test("draft corrections ignore a reference rename and send changed picture bytes only for their shot", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    const clip = footage("blue", 5, true);
    for (const n of [1, 2, 4]) generator.outputOverrides.set(n, clip);
    generator.outputOverrides.set(3, Buffer.from("failed replacement"));
    const endpoint = await savedFilm(page, studio.url);
    const current = async (): Promise<Cut> =>
      (await (await page.request.get(`${endpoint}/films`)).json()).current;
    await button("Draft only").click();
    await button("Review cut").click({ timeout: 60000 });
    await page.getByLabel("Source offset (frames)").fill("8");
    await button("Apply source offset").click();
    await expect
      .poll(async () => Object.values((await current()).sourceOffsets ?? {}), {
        timeout: 60000,
      })
      .toEqual([8]);
    const original = await current();
    const saveAndPreview = async (board: Cut["board"]) => {
      expect(
        (
          await page.request.post(`${endpoint}/storyboard`, { data: board })
        ).ok(),
      ).toBeTruthy();
      await page.reload();
      await button("Generate").click();
      await button("Preview corrections").click();
    };
    const board = original.board;
    const rider = board.shots[0].inputs?.references?.[0].imageId;
    if (!rider) throw Error("Missing rider");
    board.library = {
      [rider]: {
        name: "Cyclist",
        category: "Character",
        details: "",
        scenes: {},
      },
    };
    await saveAndPreview(board);
    const plan = page.getByRole("region", { name: "Correction preview" });
    await expect(plan.getByRole("listitem")).toHaveText([
      /Shot 1.*Reuse/,
      /Shot 2.*Reuse/,
    ]);
    await button("Apply corrections").click();
    await expect
      .poll(async () => (await current()).board.revision, { timeout: 60000 })
      .toBe(2);
    const renamed = await current();
    expect(renamed.takeIds).toEqual(original.takeIds);
    expect(generator.submissions).toHaveLength(2);
    const bytes = execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=blue:s=16x16",
        "-frames:v",
        "1",
        "-f",
        "image2pipe",
        "-c:v",
        "png",
        "pipe:1",
      ],
      { timeout: 60000 },
    );
    const replacement = await (
      await page.request.post(`${endpoint}/images?name=cyclist.png`, {
        headers: { "Content-Type": "application/octet-stream" },
        data: bytes,
      })
    ).json();
    renamed.board.shots[1].inputs = {
      references: [{ role: "Character", imageId: replacement.id }],
    };
    await saveAndPreview(renamed.board);
    await expect(plan.getByRole("listitem")).toHaveText([
      /Shot 1.*Reuse/,
      /Shot 2.*Render.*reference/i,
    ]);
    await button("Apply corrections").click();
    await expect(button("Retry draft")).toBeEnabled({ timeout: 60000 });
    expect(generator.submissions).toHaveLength(3);
    expect(
      generator.inputs.get(
        String(generator.submissions[2]["137"].inputs.image),
      ),
    ).toEqual(bytes);
    await button("Review & export").click();
    await expect(page.getByLabel("Draft player")).toHaveAttribute(
      "src",
      `/api/films/${renamed.id}/media`,
    );
    await button("Generate").click();
    await button("Retry draft").click();
    await expect
      .poll(async () => (await current()).board.revision, { timeout: 60000 })
      .toBe(3);
    const corrected = await current();
    expect(corrected.takeIds[0]).toBe(original.takeIds[0]);
    expect(corrected.takeIds[1]).not.toBe(original.takeIds[1]);
    expect(corrected.settings).toEqual(original.settings);
    expect(corrected.target).toEqual(original.target);
    expect(corrected.sourceOffsets).toEqual(original.sourceOffsets);
    expect(generator.submissions).toHaveLength(4);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("matching draft and final sizes need one pass even after retrying a failed shot", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    const clip = footage("blue", 4, true);
    generator.outputOverrides.set(1, clip);
    generator.outputOverrides.set(2, Buffer.from("damaged"));
    generator.outputOverrides.set(3, clip);
    await savedFilm(page, studio.url);
    await button("Storyboard").click();
    await page.getByText("Film format", { exact: true }).click();
    await page.getByLabel("Generation quality").selectOption("wide");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await button("Generate").click();
    await expect(page.getByLabel("Film summary")).toContainText("Same size");
    await button("Draft only").click();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      "Draft · Needs attention",
      { timeout: 60000 },
    );
    await expect(button("Retry draft")).toBeEnabled();
    await button("Retry draft").click();
    await button("Review cut").click({ timeout: 60000 });
    await expect
      .poll(() =>
        page
          .getByLabel("Draft player")
          .evaluate((v: HTMLVideoElement) => [
            v.videoWidth,
            v.videoHeight,
            v.duration,
          ]),
      )
      .toEqual([512, 288, 8]);
    await expect(page.getByLabel("Film player")).toHaveCount(0);
    expect(generator.submissions).toHaveLength(3);
    expect(generator.submissions[2]["136"].inputs.prompt).toBe(
      generator.submissions[1]["136"].inputs.prompt,
    );
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("Draft only preflights both sizes before submitting any shot", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await savedFilm(page, studio.url);
    const draft = page.getByRole("button", { name: "Draft only" });
    await expect(draft).toBeEnabled();
    generator.faults.h3Width.max = 768;
    await draft.click();
    await expect(draft).toHaveAccessibleDescription(/1024 × 576.*width.*768/);
    generator.faults.h3Width = { min: 640, max: 2048 };
    await page.getByRole("button", { name: "Check storyboard" }).click();
    await expect(draft).toBeEnabled();
    await draft.click();
    await expect(draft).toHaveAccessibleDescription(/512 × 288.*width.*640/);
    expect(generator.submissions).toHaveLength(0);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("aligned custom H3 targets keep their own aspect ratio and a chosen 16 fps", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    const clip = footage("blue", 4, true);
    generator.outputOverrides.set(1, clip);
    generator.outputOverrides.set(2, clip);
    await savedFilm(page, studio.url);
    await page.getByText("Film format", { exact: true }).click();
    await page.getByLabel("Generation quality").selectOption("custom");
    await page.getByLabel("Width (px)").fill("1151");
    await page.getByLabel("Height (px)").fill("866");
    await page.getByLabel("Film frame rate").fill("16");
    const summary = page.getByLabel("Film summary");
    await expect(summary).toContainText("Final 1152 × 864 · 16 fps · 4:3");
    await expect(summary).toContainText("Draft 512 × 384 · 4:3");
    await expect(button("Draft only")).toBeDisabled();
    await button("Storyboard").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await button("Generate").click();
    await button("Draft only").click();
    await button("Review cut").click({ timeout: 60000 });
    await expect
      .poll(() =>
        page
          .getByLabel("Draft player")
          .evaluate((v: HTMLVideoElement) => [
            v.videoWidth,
            v.videoHeight,
            v.duration,
          ]),
      )
      .toEqual([512, 384, 8]);
    await page.reload();
    await button("Generate").click();
    await expect(summary).toContainText("Final 1152 × 864 · 16 fps · 4:3");
    await page.getByText("Film format", { exact: true }).click();
    await page.getByLabel("Width (px)").fill("288");
    await page.getByLabel("Height (px)").fill("384");
    await expect(summary).toContainText("Draft 288 × 384 · 3:4");
    await expect(summary).toContainText("Same size");
    expect(generator.submissions).toHaveLength(2);
    for (const graph of generator.submissions)
      expect(graph["136"].inputs).toMatchObject({ width: 512, height: 384 });
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("Draft only keeps the H3 target while rendering an audible landscape cut", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  generator.faults.holdFirst = true;
  generator.outputOverrides.set(1, footage("red", 4, "silent"));
  generator.outputOverrides.set(2, footage("blue", 4, true));
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    await savedFilm(page, studio.url);
    const summary = page.getByLabel("Film summary");
    await expect(summary).toContainText("2 shots · 8 s");
    await expect(summary).toContainText("Draft 512 × 288 · 16:9");
    await expect(summary).toContainText("Final 1024 × 576 · 24 fps · 16:9");
    await page.getByRole("button", { name: "Draft only" }).click();
    const job = page.getByLabel("Film job", { exact: true });
    await expect(job).toContainText("Draft · Rendering film");
    await expect(job).toContainText("Active shot 1");
    await expect(job).toContainText("Elapsed");
    generator.releaseFirst();
    await expect(job).toContainText("2 of 2 shots completed", {
      timeout: 60000,
    });
    await expect(page.getByRole("button", { name: "Review cut" })).toBeVisible({
      timeout: 60000,
    });
    studio = await restartInGenerate(
      page,
      studio,
      library,
      generator.url,
      new URL(page.url()).search,
    );
    await expect(summary).toContainText("Final 1024 × 576 · 24 fps");
    await page.getByRole("button", { name: "Review cut" }).click();
    await expect(
      page.getByRole("heading", { name: "Draft cut" }),
    ).toBeVisible();
    await expect(
      page.getByText(/storyboard revision 1 · 512 × 288 · 24 fps/),
    ).toBeVisible();
    const player = page.getByLabel("Draft player");
    const result = await player.evaluate(async (v: HTMLVideoElement) => {
      await v.play();
      const ctx = new AudioContext();
      try {
        const audio = await ctx.decodeAudioData(
          await (await fetch(v.currentSrc)).arrayBuffer(),
        );
        const samples = audio.getChannelData(0);
        const tone = (s: number) =>
          samples
            .subarray(s * audio.sampleRate, (s + 1) * audio.sampleRate)
            .some((x) => Math.abs(x) > 0.02);
        return [v.videoWidth, v.videoHeight, v.duration, tone(1), tone(5)];
      } finally {
        await ctx.close();
      }
    });
    expect(result).toEqual([512, 288, 8, false, true]);
    expect(generator.submissions).toHaveLength(2);
    for (const graph of generator.submissions)
      expect(graph["136"].inputs).toMatchObject({
        width: 512,
        height: 288,
        length: 243,
      });
  } finally {
    generator.releaseFirst();
    await studio.stop();
    await generator.stop();
  }
});

test("a legacy mixed film stays playable through a portrait draft and trim", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    const clip = footage("blue", 4, true);
    generator.outputOverrides.set(2, clip);
    generator.outputOverrides.set(4, clip);
    await savedFilm(page, studio.url, true);
    await expect(button("Draft only")).toBeDisabled();
    await expect(page.getByLabel("Film summary")).toContainText(
      "Choose and save a film aspect ratio",
    );
    await button("Generate film").click();
    await button("Review cut").click({ timeout: 60000 });
    const film = page.getByLabel("Film player");
    const src = await film.getAttribute("src");
    expect(src).toBeTruthy();
    await button("Storyboard").click();
    await page.getByText("Film format", { exact: true }).click();
    await page.getByLabel("Aspect ratio").selectOption("portrait");
    await page.getByLabel("Generation quality").selectOption("portrait-large");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await button("Generate").click();
    const summary = page.getByLabel("Film summary");
    await expect(summary).toContainText("Draft 288 × 512 · 9:16");
    await expect(summary).toContainText("Final 576 × 1024 · 16 fps · 9:16");
    await button("Draft only").click();
    await button("Review & export").click();
    const draft = page.getByLabel("Draft player");
    await expect(draft).toBeVisible({ timeout: 60000 });
    await expect(
      page.getByLabel("Review take").getByRole("option"),
    ).toHaveCount(1);
    await page.getByLabel("Trim start (frames)").fill("8");
    await button("Apply trims").click();
    await expect
      .poll(
        () =>
          draft.evaluate((v: HTMLVideoElement) => [
            v.videoWidth,
            v.videoHeight,
            v.duration,
          ]),
        { timeout: 60000 },
      )
      .toEqual([288, 512, 4.5]);
    await page.reload();
    await button("Review & export").click();
    await expect(draft).toBeVisible();
    await expect(film).toHaveAttribute("src", String(src));
    await expect
      .poll(() =>
        film.evaluate((v: HTMLVideoElement) => [
          v.videoWidth,
          v.videoHeight,
          v.duration,
        ]),
      )
      .toEqual([480, 320, 5]);
    await expect(
      page.getByText(/Final target 576 × 1024 · 16 fps/),
    ).toBeVisible();
    expect(generator.submissions).toHaveLength(4);
    expect(generator.submissions[2]["7"].inputs).toMatchObject({
      width: 288,
      height: 512,
    });
    expect(generator.submissions[3]["136"].inputs).toMatchObject({
      width: 288,
      height: 512,
    });
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
