import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { blankShot, type Shot } from "../shared/storyboard.ts";
import type { Cut } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";
import { startGenerator } from "./generator.ts";
import { frameNumbers, numberedTake } from "./footage.ts";
import { generateFilm, startStudio } from "./studio.ts";

async function cyclist(page: Page, url: string, extra: Shot[] = []) {
  await page.goto(url);
  await page.getByLabel("Project name").fill("Cyclist at the station");
  await page.getByLabel("Full H3 takes").uncheck();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Add shot", exact: true }),
  ).toBeVisible();
  const [{ id }] = await (await page.request.get(`${url}/api/projects`)).json();
  const endpoint = `${url}/api/projects/${id}`;
  const portrait = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=blue:s=32x32",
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
  const image = await (
    await page.request.post(`${endpoint}/images?name=cyclist.png`, {
      headers: { "Content-Type": "application/octet-stream" },
      data: portrait,
    })
  ).json();
  const board = await (await page.request.get(`${endpoint}/storyboard`)).json();
  const shot = { ...blankShot(), profile: "wan-opening@1", duration: 0.5 };
  const result = await page.request.post(`${endpoint}/storyboard`, {
    data: {
      ...board,
      shots: [
        {
          ...shot,
          id: "source",
          prompt: "Cyclist stops",
          openingImageId: image.id,
        },
        {
          ...shot,
          id: "dismount",
          prompt: "Cyclist dismounts",
          continuation: { shotId: "source", frame: "cut-end" },
        },
        {
          ...shot,
          id: "inside",
          prompt: "Cyclist enters the station",
          openingImageId: image.id,
        },
        ...extra,
      ],
    },
  });
  expect(result.ok()).toBeTruthy();
  await page.reload();
  await generateFilm(page);
  await page
    .getByRole("button", { name: "Review & export", exact: true })
    .click();
  await expect(page.getByLabel("Film player")).toBeVisible({ timeout: 60000 });
  return endpoint;
}

test("corrections follow the changed source through a chain while protecting locks and pinned frames", async ({
  page,
}, info) => {
  test.setTimeout(360000);
  const generator = await startGenerator(info.outputPath("backend"));
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    const endpoint = await cyclist(page, studio.url, [
      {
        ...blankShot(),
        id: "stand",
        prompt: "Stand at the platform",
        profile: "wan-opening@1",
        duration: 0.5,
        continuation: { shotId: "dismount", frame: "cut-end" },
      },
    ]);
    const current = async (): Promise<Cut> =>
      (await (await page.request.get(`${endpoint}/films`)).json()).current;
    const initial = await current();
    const board = initial.board;
    board.shots.push({
      ...board.shots[3],
      id: "pinned",
      prompt: "Check original bicycle",
      continuation: { shotId: "source", takeId: initial.takeIds[0], frame: 2 },
    });
    async function preview() {
      const saved = await page.request.post(`${endpoint}/storyboard`, {
        data: board,
      });
      expect(saved.ok()).toBeTruthy();
      board.revision = (await saved.json()).revision;
      await page.reload();
      await button("Render").click();
      await button("Preview corrections").click();
    }
    await preview();
    await button("Apply corrections").click();
    await expect
      .poll(async () => (await current()).board.revision, { timeout: 60000 })
      .toBe(2);
    const pinned = await current();
    expect(generator.submissions).toHaveLength(5);
    board.shots[0].loraStrength = 0.65;
    board.shots[3].locked = true;
    await preview();
    const plan = page.getByRole("region", { name: "Correction preview" });
    await expect(plan).toContainText(/Shot 4.*locked/i);
    await expect(button("Apply corrections")).toBeDisabled();
    const blocked = await page.request.post(`${endpoint}/films`, {
      data: {
        action: "correct",
        cutId: pinned.id,
        revision: board.revision,
        seed: "same",
      },
    });
    expect(blocked.ok()).toBeFalsy();
    board.shots[3].locked = false;
    await preview();
    await expect(plan.getByRole("listitem")).toHaveText([
      /Shot 1.*Render.*adapter/i,
      /Shot 2.*Render.*continuation.*shot 1/i,
      /Shot 3.*Reuse/,
      /Shot 4.*Render.*continuation.*shot 2/i,
      /Shot 5.*Reuse.*pinned/i,
    ]);
    expect(generator.submissions).toHaveLength(5);
    await page.getByLabel("Correction seed").selectOption("fresh");
    await button("Apply corrections").click();
    await expect
      .poll(async () => (await current()).board.revision, { timeout: 60000 })
      .toBe(4);
    const corrected = await current();
    expect(
      generator.submissions.slice(5).map((g) => g["5"].inputs.text),
    ).toEqual(["Cyclist stops", "Cyclist dismounts", "Stand at the platform"]);
    expect(generator.submissions[5]["16"].inputs.strength_model).toBe(0.65);
    expect(generator.submissions[5]["10"].inputs.noise_seed).not.toBe(
      generator.submissions[0]["10"].inputs.noise_seed,
    );
    const takes: Take[] = await (
      await page.request.get(`${endpoint}/takes`)
    ).json();
    const selected = corrected.takeIds.map((id) =>
      takes.find((t) => t.id === id),
    );
    expect(selected[1]?.continuation?.takeId).toBe(corrected.takeIds[0]);
    expect(selected[3]?.continuation?.takeId).toBe(corrected.takeIds[1]);
    expect(corrected.takeIds[2]).toBe(pinned.takeIds[2]);
    expect(corrected.takeIds[4]).toBe(pinned.takeIds[4]);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("retry waits for saved edits and rebuilds a changed source and its continuation", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("backend"));
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const endpoint = await cyclist(page, studio.url);
    generator.outputOverrides.set(6, Buffer.from("invalid footage"));
    await generateFilm(page);
    const retry = page.getByRole("button", { name: "Retry film", exact: true });
    await expect(retry).toBeEnabled({ timeout: 30000 });
    const { latest } = await (
      await page.request.get(`${endpoint}/films`)
    ).json();
    const tab = (name: string) =>
      page.getByRole("button", { name, exact: true }).click();
    await tab("Storyboard");
    await page.getByRole("button", { name: /^1\. Cyclist stops/ }).click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Cyclist turns");
    await tab("Render");
    await expect(retry).toBeDisabled();
    await tab("Storyboard");
    await tab("Save storyboard");
    await tab("Render");
    const stale = await page.request.post(`${endpoint}/films`, {
      data: {
        action: "retry",
        cutId: latest.id,
        revision: latest.board.revision,
        settings: latest.settings,
      },
    });
    expect(stale.status()).toBe(409);
    await retry.click();
    await expect(page.getByRole("button", { name: "Review cut" })).toBeVisible({
      timeout: 30000,
    });
    expect(
      generator.submissions.slice(6).map((g) => g["5"].inputs.text),
    ).toEqual([
      "Cyclist turns",
      "Cyclist dismounts",
      "Cyclist enters the station",
    ]);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("a cyclist source replacement can keep or rebuild the dismount while the independent station take stays byte-identical", async ({
  page,
}, info) => {
  test.setTimeout(660000);
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const endpoint = await cyclist(page, studio.url);
    const current = async () =>
      (await (await page.request.get(`${endpoint}/films`)).json()).current;
    const media = async (path: string) =>
      (await page.request.get(studio.url + path)).body();
    const initial = await current();
    const independent = `/api/takes/${initial.takeIds[2]}/media`;
    const bytes = await media(independent);
    const film = page.getByLabel("Film player");
    let previous = await film.getAttribute("src");
    async function nextCut() {
      await expect(film).not.toHaveAttribute("src", previous ?? "", {
        timeout: 60000,
      });
      previous = await film.getAttribute("src");
    }
    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByLabel("Retake shot 1", { exact: true }).check();
    generator.outputOverrides.set(4, generator.media);
    await page.getByRole("button", { name: "Render 1 marked shot" }).click();
    await expect(page.getByText("Retakes ready to compare")).toBeVisible({
      timeout: 60000,
    });
    async function use(index: number) {
      await page.getByRole("tab", { name: "Compare & trim" }).click();
      await page.getByLabel("Review take").selectOption({ index });
      await page.getByRole("button", { name: "Use this take" }).click();
    }
    const effects = page.getByRole("region", {
      name: "Affected continuations",
    });
    await use(1);
    await expect(effects).toContainText("Cyclist dismounts");
    await expect(effects).not.toContainText("Cyclist enters the station");
    expect(generator.submissions).toHaveLength(4);
    await effects
      .getByRole("button", { name: "Keep existing continuations" })
      .click();
    await nextCut();
    expect((await current()).takeIds[1]).toBe(initial.takeIds[1]);
    await use(0);
    await nextCut();
    await use(1);
    await effects
      .getByRole("button", { name: "Regenerate affected continuations" })
      .click();
    await nextCut();
    const revised = await current();
    expect(revised.takeIds[1]).not.toBe(initial.takeIds[1]);
    expect(revised.takeIds[2]).toBe(initial.takeIds[2]);
    expect(await media(independent)).toEqual(bytes);
    expect(generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
      "Cyclist stops",
      "Cyclist dismounts",
      "Cyclist enters the station",
      "Cyclist stops",
      "Cyclist dismounts",
    ]);
    expect(generator.submissions[4]["15"].inputs.image).not.toBe(
      generator.submissions[1]["15"].inputs.image,
    );
    await film.evaluate((v: HTMLVideoElement) => v.play());
    await expect
      .poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0.1);
    const complete = await media(previous ?? "");
    generator.outputOverrides.set(6, Buffer.from("invalid footage"));
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel("Trim end (frames)").fill("1");
    await page.getByRole("button", { name: "Apply trims" }).click();
    await expect(effects).toContainText("frame 6");
    await effects
      .getByRole("button", { name: "Regenerate affected continuations" })
      .click();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await expect(page.getByText(/Film failed · Shot 2/)).toBeVisible({
      timeout: 60000,
    });
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await expect(film).toHaveAttribute("src", previous ?? "");
    expect(await media(previous ?? "")).toEqual(complete);
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await page.getByRole("button", { name: "Retry film" }).click();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await nextCut();
    const recovered = await current();
    expect(recovered.trims?.source?.tail).toBe(1);
    expect(recovered.takeIds[0]).toBe(revised.takeIds[0]);
    expect(recovered.takeIds[2]).toBe(initial.takeIds[2]);
    expect(generator.submissions).toHaveLength(7);
    expect(await media(previous ?? "")).not.toEqual(complete);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("trims follow the displayed source frame through a chain while exact frames and pinned takes keep their source", async ({
  page,
}, info) => {
  test.setTimeout(600000);
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const shot = { ...blankShot(), profile: "wan-opening@1", duration: 0.5 };
    const endpoint = await cyclist(page, studio.url, [
      {
        ...shot,
        id: "stand",
        prompt: "Stand at the platform",
        continuation: { shotId: "dismount", frame: "cut-end" },
      },
      {
        ...shot,
        id: "fixed",
        prompt: "Check the brakes",
        continuation: { shotId: "source", frame: 2 },
      },
    ]);
    const current = async () =>
      (await (await page.request.get(`${endpoint}/films`)).json()).current;
    const first = await current();
    const board = first.board;
    board.shots[0].prompt = "Blue bell rings"; // 24 fps test footage
    board.shots.push({
      ...shot,
      id: "pinned",
      prompt: "Check original bicycle",
      continuation: { shotId: "source", takeId: first.takeIds[0], frame: 2 },
    });
    expect(
      (await page.request.post(`${endpoint}/storyboard`, { data: board })).ok(),
    ).toBeTruthy();
    await page.reload();
    await page.getByText("Film format", { exact: true }).click();
    await page.getByLabel("Film frame rate").fill("32");
    await generateFilm(page);
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const film = page.getByLabel("Film player");
    await expect(film).not.toHaveAttribute(
      "src",
      `/api/films/${first.id}/media`,
      { timeout: 60000 },
    );
    let original = await current();
    const takes = async () =>
      (await (
        await page.request.get(`${endpoint}/takes`)
      ).json()) as import("../shared/types.ts").Take[];
    expect(
      (await takes()).find((t) => t.id === original.takeIds[1])?.continuation
        ?.frame,
    ).toBe(11);
    const effects = page.getByRole("region", {
      name: "Affected continuations",
    });
    async function trim(head: number, tail: number) {
      await page.getByRole("tab", { name: "Compare & trim" }).click();
      await page.getByLabel("Trim start (frames)").fill(String(head));
      await page.getByLabel("Trim end (frames)").fill(String(tail));
      await page.getByRole("button", { name: "Apply trims" }).click();
    }
    await trim(1, 0);
    await expect(film).not.toHaveAttribute(
      "src",
      `/api/films/${original.id}/media`,
      { timeout: 60000 },
    );
    original = await current();
    await trim(1, 1);
    await expect(effects).toContainText("frame 10");
    await expect(effects).toContainText("Stand at the platform");
    await expect(effects).not.toContainText("Check the brakes");
    await expect(effects).not.toContainText("Check original bicycle");
    const before = generator.submissions.length;
    await effects
      .getByRole("button", { name: "Regenerate affected continuations" })
      .click();
    await expect(film).not.toHaveAttribute(
      "src",
      `/api/films/${original.id}/media`,
      { timeout: 60000 },
    );
    const revised = await current();
    expect(
      generator.submissions.slice(before).map((g) => g["5"].inputs.text),
    ).toEqual(["Cyclist dismounts", "Stand at the platform"]);
    const completed = await takes();
    expect(
      completed.find((t) => t.id === revised.takeIds[1])?.continuation,
    ).toMatchObject({ takeId: original.takeIds[0], frame: 10 });
    expect(
      completed.find((t) => t.id === revised.takeIds[3])?.continuation,
    ).toMatchObject({ takeId: revised.takeIds[1], frame: 7 });
    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByLabel("Retake shot 1", { exact: true }).check();
    await page.getByLabel("After batch succeeds").selectOption("automatic");
    await page.getByRole("button", { name: "Render 1 marked shot" }).click();
    await expect(effects).toContainText("Check the brakes");
    await expect(effects).not.toContainText("Check original bicycle");
    await expect(effects).not.toContainText("Cyclist enters the station");
    await effects.getByRole("button", { name: "Cancel edit" }).click();
    expect(generator.submissions.length).toBe(before + 2);
    // A cut can reorder existing footage without rerendering it.
    const reordered = {
      ...revised.board,
      shots: [...revised.board.shots].reverse(),
    };
    expect(
      (
        await page.request.post(`${endpoint}/storyboard`, { data: reordered })
      ).ok(),
    ).toBeTruthy();
    await expect(film).not.toHaveAttribute(
      "src",
      `/api/films/${revised.id}/media`,
      { timeout: 60000 },
    );
    const moved = await current();
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel("Review shot").selectOption("source");
    await trim(1, 0);
    await expect(effects).toContainText("Stand at the platform");
    await effects
      .getByRole("button", { name: "Regenerate affected continuations" })
      .click();
    await expect(film).not.toHaveAttribute(
      "src",
      `/api/films/${moved.id}/media`,
      { timeout: 60000 },
    );
    const reorderedCut = await current();
    const reorderedTakes = await takes();
    const stand = reorderedCut.board.shots.findIndex(
      (s: Shot) => s.id === "stand",
    );
    const dismount = reorderedCut.board.shots.findIndex(
      (s: Shot) => s.id === "dismount",
    );
    expect(
      reorderedTakes.find((t) => t.id === reorderedCut.takeIds[stand])
        ?.continuation?.takeId,
    ).toBe(reorderedCut.takeIds[dismount]);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("sliding a trimmed source changes only the continuations following its displayed end", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    generator.outputOverrides.set(
      1,
      await numberedTake(info.outputPath("source.mp4")),
    );
    const endpoint = await cyclist(page, studio.url, [
      {
        ...blankShot(),
        profile: "wan-opening@1",
        duration: 0.5,
        id: "fixed",
        prompt: "Fixed bicycle",
        continuation: { shotId: "source", frame: 2 },
      },
    ]);
    const film = page.getByLabel("Film player");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    let previous = await film.getAttribute("src");
    const nextCut = async () => {
      await expect(film).not.toHaveAttribute("src", previous ?? "", {
        timeout: 60000,
      });
      previous = await film.getAttribute("src");
    };
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel("Trim start (frames)").fill("1");
    await button("Apply trims").click();
    await nextCut();
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    const offset = page.getByLabel("Source offset (frames)");
    await offset.fill("4");
    await button("Apply source offset").click();
    const effects = page.getByRole("region", {
      name: "Affected continuations",
    });
    await expect(effects).toContainText("supplies frame 17");
    await expect(effects).not.toContainText("Fixed bicycle");
    await button("Keep existing continuations").click();
    await nextCut();
    expect(generator.submissions).toHaveLength(4);
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await expect(page.getByLabel("Trim start (frames)")).toHaveValue("1");
    await offset.fill("6");
    await button("Apply source offset").click();
    await expect(effects).toContainText("supplies frame 20");
    generator.outputOverrides.set(5, Buffer.from("failed transfer"));
    await button("Regenerate affected continuations").click();
    await button("Render").click();
    await expect(button("Retry film")).toBeEnabled({ timeout: 60000 });
    await button("Retry film").click();
    await button("Review & export").click();
    await nextCut();
    await expect(offset).toHaveValue("6");
    const { current } = await (
      await page.request.get(`${endpoint}/films`)
    ).json();
    const takes = (await (
      await page.request.get(`${endpoint}/takes`)
    ).json()) as import("../shared/types.ts").Take[];
    expect(
      takes.find((t) => t.id === current.takeIds[1])?.continuation?.frame,
    ).toBe(20);
    expect(generator.submissions).toHaveLength(6);
    const input = generator.inputs.get(
      String(generator.submissions[5]["15"].inputs.image),
    );
    if (!input) throw Error("Missing continuation image");
    expect(frameNumbers(input)).toEqual([20]);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("shortening a storyboard shot asks which continuations to regenerate", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await cyclist(page, studio.url);
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByRole("button", { name: /^1\. Cyclist stops/ }).click();
    await page
      .getByLabel("Cut duration (seconds)", { exact: true })
      .fill(".25");
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    const decision = page.getByRole("button", {
      name: "Review affected continuations",
    });
    await expect(decision).toBeInViewport({ ratio: 1 });
    await decision.press("Enter");
    const effects = page.getByRole("region", {
      name: "Affected continuations",
    });
    await expect(
      effects.getByRole("button", { name: "Keep existing continuations" }),
    ).toBeInViewport({ ratio: 1 });
    await expect(effects).toContainText("used frame 7");
    await expect(effects).toContainText("supplies frame 3");
    const film = page.getByLabel("Film player");
    const original = await film.getAttribute("src");
    await page.reload();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await effects
      .getByRole("button", { name: "Regenerate affected continuations" })
      .click();
    await expect(film).not.toHaveAttribute("src", original ?? "", {
      timeout: 60000,
    });
    await expect
      .poll(() => film.evaluate((v: HTMLVideoElement) => v.duration))
      .toBe(1.25);
    expect(generator.submissions).toHaveLength(4);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
