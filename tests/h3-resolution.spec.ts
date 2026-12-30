import { expect, test } from "@playwright/test";
import { h3Size } from "../shared/native.ts";
import { cutTimeline } from "../shared/film.ts";
import {
  blankShot,
  blankStoryboard,
  takeTiming,
} from "../shared/storyboard.ts";
import { filmSize } from "../shared/production.ts";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";

test("full H3 takes stay on the trained frame grid and preserve manual trims", () => {
  const profile = "h3-ref2va@1";
  const shots = [4, 5, 6, 7, 10, 15].map((duration) => ({
    ...blankShot(),
    profile,
    duration,
  }));
  const frames = [124, 124, 158, 175, 243, 362];
  const board = { ...blankStoryboard(), fullTakes: true, shots };
  const settings = { width: 512, height: 288, fps: 24 };
  expect(
    shots.map((s) => takeTiming(profile, s.duration, true).frames),
  ).toEqual(frames);
  const spans = cutTimeline({
    board,
    settings,
    trims: { [shots[3].id]: { head: 3, tail: 4 } },
  });
  expect(spans.map((s) => s.frames)).toEqual(frames);
  expect(spans[3]).toMatchObject({ sourceStart: 3, sourceEnd: 171 });
  expect(spans[4].startFrame).toBe(124 + 124 + 158 + 175 - 7);
  expect(
    cutTimeline({ board: { ...board, fullTakes: undefined }, settings })[3]
      .sourceEnd,
  ).toBe(168);
});

test("H3 targets respect orientation, export bounds and mixed workflows", () => {
  const target = { mode: "target", megapixels: 1 } as const;
  expect(h3Size("wide", target)).toEqual({ width: 1344, height: 736 });
  expect(h3Size("portrait-large", target)).toEqual({
    width: 736,
    height: 1344,
  });
  expect(h3Size("square", target)).toEqual({ width: 992, height: 992 });
  expect(h3Size("wide", { ...target, megapixels: 10 })).toBeUndefined();
  const board = {
    ...blankStoryboard(),
    defaults: { profile: "h3-ref2va@1" },
    h3Resolution: target,
    shots: [blankShot(), { ...blankShot(), scene: "B" }],
    scenes: { B: { profile: "wan-text@1" } },
  };
  expect(filmSize(board, "wide")).toEqual({ width: 512, height: 288 });
});

test("H3 film saves the target and submits aligned custom dimensions", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const { id } = await (
      await page.request.post(`${studio.url}/api/projects`, {
        data: { name: "H3 film" },
      })
    ).json();
    const endpoint = `${studio.url}/api/projects/${id}`;
    const image = await (
      await page.request.post(`${endpoint}/images?name=rider.png`, {
        headers: { "Content-Type": "application/octet-stream" },
        data: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPSkAAAAASUVORK5CYII=",
          "base64",
        ),
      })
    ).json();
    const url = `${endpoint}/storyboard`;
    const board = await (await page.request.get(url)).json();
    for (const h3Resolution of [
      { mode: "target", megapixels: -1 },
      { mode: "custom", width: 4097, height: 768 },
      { mode: "custom", width: 32.5, height: 32 },
    ]) {
      const invalid = await page.request.post(url, {
        data: { ...board, h3Resolution },
      });
      expect(invalid.status()).toBe(400);
    }
    const saved = await page.request.post(url, {
      data: {
        ...board,
        cast: [
          {
            name: "Rider",
            id: "rider",
            appearance: "",
            costume: "",
            portraitIds: [image.id],
            defaultPortraitId: image.id,
          },
        ],
        shots: [
          {
            ...blankShot(),
            duration: 4,
            prompt: "<Picture 1> waves.",
            cast: [{ memberId: "rider" }],
          },
        ],
      },
    });
    expect(saved.ok()).toBeTruthy();
    await page.goto(`${studio.url}?project=${id}`);
    const format = page.getByText("Film format", { exact: true });
    const quality = page.getByLabel("Generation quality");
    const save = page.getByRole("button", {
      name: "Save storyboard",
      exact: true,
    });
    await format.click();
    await quality.selectOption("target");
    const mp = page.getByLabel("Target megapixels", { exact: true });
    await mp.fill("10");
    await expect(mp).toHaveAttribute("aria-invalid", "true");
    await page.getByLabel("Aspect ratio").selectOption("square");
    await expect(mp).toHaveAttribute("aria-invalid", "false");
    await page.getByLabel("Aspect ratio").selectOption("wide");
    await mp.fill("1.03");
    await expect(page.getByText(/1344 × 768 · 1.032 MP/)).toBeVisible();
    await save.click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await page.reload();
    await format.click();
    await expect(mp).toHaveValue("1.03");
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Planned workflow").selectOption("wan-text@1");
    await expect(mp).toHaveCount(0);
    await expect(quality).toHaveValue("wide");
    await page.getByLabel("Planned workflow").selectOption("h3-ref2va@1");
    await expect(mp).toHaveValue("1.03");
    await quality.selectOption("custom");
    await page.getByLabel("Width (px)").fill("1535");
    await page.getByLabel("Height (px)").fill("865");
    await expect(page.getByText(/1536 × 864 · 1.327 MP/)).toBeVisible();
    await save.click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 3",
    );
    await generateFilm(page);
    await expect.poll(() => generator.submissions.length).toBe(1);
    const size = { width: 1536, height: 864 };
    expect(generator.submissions[0]["136"].inputs).toMatchObject(size);
    const films = await (await page.request.get(`${endpoint}/films`)).json();
    expect(films.latest.settings).toMatchObject(size);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
