import { expect, test as base } from "@playwright/test";
import { blankShot, type Shot } from "../shared/storyboard.ts";
import type { Cut } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";
import { frameNumbers, wanClip } from "./footage.ts";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

const test = base.extend<{
  run: {
    generator: Awaited<ReturnType<typeof startGenerator>>;
    endpoint: string;
    first: Shot;
    next: (frame: number | "cut-end") => Shot;
    current: () => Promise<Cut>;
    save: (shots: Shot[]) => Promise<void>;
    draftClip: Buffer;
    finalClip: Buffer;
  };
}>({
  run: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("backend"));
    const studio = await startStudio(info.outputPath("library"), generator.url);
    try {
      const draftClip = await wanClip(info.outputPath("d.mp4"), "768:432");
      const finalClip = await wanClip(info.outputPath("f.mp4"), "1280:720");
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await page.goto(studio.url);
      await page.getByLabel("Project name").fill("Journey");
      await page.getByLabel("Full H3 takes").uncheck();
      await button("Create project").click();
      await expect(page).toHaveURL(/project=/);
      const endpoint = `${studio.url}/api/projects/${new URL(page.url()).searchParams.get("project")}`;
      const current = async (): Promise<Cut> =>
        (await (await page.request.get(`${endpoint}/films`)).json()).current;
      const save = async (shots: Shot[]) => {
        const board = await (
          await page.request.get(`${endpoint}/storyboard`)
        ).json();
        const response = await page.request.post(`${endpoint}/storyboard`, {
          data: { ...board, shots, filmPreset: "wide-large" },
        });
        expect(response.ok(), await response.text()).toBeTruthy();
        await page.reload();
        await button("Render").click();
      };
      const first = {
        ...blankShot(),
        duration: 2,
        profile: "wan-opening@1",
        prompt: "Arrival",
      };
      const next = (frame: number | "cut-end") => ({
        ...blankShot(),
        profile: first.profile,
        prompt: "Car stops",
        continuation: { shotId: first.id, frame },
      });
      await use({
        generator,
        endpoint,
        first,
        next,
        current,
        save,
        draftClip,
        finalClip,
      });
    } finally {
      await studio.stop();
      await generator.stop();
    }
  },
});

test("Wan promotion retains the generated still and explicit frame, and follows the trimmed offset", async ({
  page,
  run,
}) => {
  test.setTimeout(300000);
  const {
    generator,
    endpoint,
    first,
    next,
    current,
    save,
    draftClip,
    finalClip,
  } = run;
  const { submissions, outputOverrides } = generator;
  for (const i of [1, 2, 3, 4, 5]) outputOverrides.set(i, draftClip);
  for (const i of [6, 7, 8]) outputOverrides.set(i, finalClip);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await save([first, next("cut-end"), next(7)]);
  await page.getByLabel("Film frame rate").fill("24");
  await button("Render draft for approval").click();
  await button("Review cut").click({ timeout: 60000 });
  for (const [field, value, action] of [
    ["Source offset (frames)", "12", "Apply source offset"],
    ["Trim end (frames)", "6", "Apply trims"],
  ]) {
    const before = await current();
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel(field).fill(value);
    await button(action).click();
    await button("Regenerate affected continuations").click();
    await expect(page.getByLabel("Draft player")).not.toHaveAttribute(
      "src",
      `/api/films/${before.id}/media`,
      { timeout: 60000 },
    );
  }
  const draft = await current();
  expect(submissions).toHaveLength(5);
  expect(submissions[0]["113"]).toBeDefined();
  await button("Render final").click();
  await button("Review cut").click({ timeout: 60000 });
  await expect(page.getByLabel("Film player")).toBeVisible({ timeout: 60000 });
  const final = await current();
  expect(final.trims).toEqual(draft.trims);
  expect(final.sourceOffsets).toEqual(draft.sourceOffsets);
  expect(submissions).toHaveLength(8);
  expect(submissions[5]["113"]).toBeUndefined();
  const takes: Take[] = await (
    await page.request.get(`${endpoint}/takes`)
  ).json();
  const chosen = final.takeIds.map((id) => takes.find((t) => t.id === id));
  expect(chosen[0]?.openingImage).toEqual(
    takes.find((t) => t.id === draft.takeIds[0])?.openingImage,
  );
  // The source ends at output frame 53 (12 + 48 - 6 - 1), native frame 35.
  for (const [index, frame] of [
    [1, 35],
    [2, 7],
  ]) {
    expect(chosen[index]?.continuation).toMatchObject({
      takeId: final.takeIds[0],
      frame,
    });
    const png = generator.inputs.get(
      String(submissions[index + 5]["15"].inputs.image),
    );
    expect(frameNumbers(png ?? Buffer.alloc(0))).toEqual([frame]);
  }
});

test("a low-resolution pin blocks promotion and a replacement full-size pin keeps its explicit frame", async ({
  page,
  run,
}) => {
  test.setTimeout(300000);
  const {
    generator,
    endpoint,
    first,
    next,
    current,
    save,
    draftClip,
    finalClip,
  } = run;
  const { submissions, outputOverrides } = generator;
  for (const i of [1, 2, 3, 5, 6]) outputOverrides.set(i, draftClip);
  for (const i of [4, 7, 8]) outputOverrides.set(i, finalClip);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await save([first]);
  await button("Render draft").click();
  await button("Review cut").click({ timeout: 60000 });
  const [low] = (await current()).takeIds;
  const pinned = (takeId: string) => ({
    ...next(12),
    continuation: { shotId: first.id, takeId, frame: 12 },
  });
  await save([first, pinned(low)]);
  await button("Render draft").click();
  await button("Review cut").click({ timeout: 60000 });
  await button("Render final").click();
  await expect(page.getByRole("alert")).toContainText(
    /Shot 2.*pinned.*768 × 432.*1280 × 720.*Storyboard/i,
  );
  expect(submissions).toHaveLength(3);
  await save([first]);
  await expect(page.getByLabel("Film summary", { exact: true })).toContainText(
    "Generate 1 opening still.",
  );
  await button("Render final now").click();
  // The previous draft remains reviewable while its high-resolution replacement renders.
  await button("Review & export").click();
  await expect(page.getByLabel("Film player")).toBeVisible({ timeout: 60000 });
  const [high] = (await current()).takeIds;
  await save([first, pinned(high)]);
  await button("Render draft for approval").click();
  await expect(page.getByLabel("Full cut player")).toBeVisible({
    timeout: 60000,
  });
  await button("Render final").click();
  await expect
    .poll(async () => (await current()).approvedDraftId, { timeout: 60000 })
    .toBeTruthy();
  const result = await current();
  expect(result.takeIds[0]).not.toBe(high);
  const takes: Take[] = await (
    await page.request.get(`${endpoint}/takes`)
  ).json();
  expect(
    takes.find((t) => t.id === result.takeIds[1])?.continuation,
  ).toMatchObject({ takeId: high, frame: 12, binding: { pinnedTake: true } });
  expect(submissions).toHaveLength(8);
  expect(submissions[7]["15"]).toEqual(submissions[5]["15"]);

  // A real import must still switch off generation alongside extracted frames.
  await button("Create").click();
  const permission = page.getByLabel("Allow automatic image generation");
  await expect(permission).toBeChecked();
  await button("Film images").click();
  await page
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/approach.jpg");
  await expect(page.getByLabel("Reference name")).toHaveValue("approach.jpg");
  await button("Close images").click();
  await expect(permission).not.toBeChecked();
  expect(submissions).toHaveLength(8);
});

test("the final pass cannot change the source of a locked continuation", async ({
  page,
  run,
}) => {
  const { generator, first, next, save, draftClip } = run;
  for (const i of [1, 2]) generator.outputOverrides.set(i, draftClip);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await save([first, { ...next("cut-end"), locked: true }]);
  await button("Render draft for approval").click();
  await button("Review cut").click({ timeout: 60000 });
  await button("Render final").click();
  await expect(page.getByRole("alert")).toContainText(
    /Shot 2.*locked.*source/i,
  );
  expect(generator.submissions).toHaveLength(2);
});

test("keeping an old continuation after a trim needs a new decision before approval", async ({
  page,
  run,
}) => {
  const { generator, first, next, save, draftClip, current } = run;
  for (const i of [1, 2]) generator.outputOverrides.set(i, draftClip);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await save([first, next("cut-end")]);
  await button("Render draft for approval").click();
  await button("Review cut").click({ timeout: 60000 });
  const before = await current();
  await page.getByRole("tab", { name: "Compare & trim" }).click();
  await page.getByLabel("Trim end (frames)").fill("8");
  await button("Apply trims").click();
  await button("Keep existing continuations").click();
  await expect(page.getByLabel("Draft player")).not.toHaveAttribute(
    "src",
    `/api/films/${before.id}/media`,
    { timeout: 60000 },
  );
  await button("Render final").click();
  await expect(page.getByRole("alert")).toContainText(
    /Shot 2.*frame 31.*frame 23.*corrections/i,
  );
  expect(generator.submissions).toHaveLength(2);
});

test("the source renders before its continuation even when playback was reordered", async ({
  page,
  run,
}) => {
  const {
    generator,
    first,
    next,
    save,
    draftClip,
    finalClip,
    current,
    endpoint,
  } = run;
  for (const i of [1, 2]) generator.outputOverrides.set(i, draftClip);
  for (const i of [3, 4]) generator.outputOverrides.set(i, finalClip);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const continuation = next(7);
  await save([first, continuation]);
  await button("Render draft").click();
  await button("Review cut").click({ timeout: 60000 });
  await save([continuation, first]);
  await expect
    .poll(async () => (await current()).board.shots[0].id, { timeout: 60000 })
    .toBe(continuation.id);
  await button("Review & export").click();
  await button("Render final").click();
  await button("Review cut").click({ timeout: 60000 });
  await expect(page.getByLabel("Film player")).toBeVisible({ timeout: 60000 });
  const final = await current();
  const takes: Take[] = await (
    await page.request.get(`${endpoint}/takes`)
  ).json();
  expect(
    takes.find((t) => t.id === final.takeIds[0])?.continuation,
  ).toMatchObject({ takeId: final.takeIds[1], frame: 7 });
  expect(generator.submissions.slice(2).map((g) => g["5"].inputs.text)).toEqual(
    ["Arrival", "Car stops"],
  );
});
