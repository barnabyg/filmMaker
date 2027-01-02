import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import type { Cut } from "../shared/film.ts";
import { blankShot } from "../shared/storyboard.ts";
import { startGenerator } from "./generator.ts";
import { footage, h3Clip, wanClip } from "./footage.ts";
import { startStudio, restartInGenerate } from "./studio.ts";

function settingPicture() {
  return execFileSync(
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
}
async function savedFilm(
  page: Page,
  url: string,
  legacyMixed = false,
  setting?: Buffer,
) {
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
  const location =
    setting &&
    (await (
      await page.request.post(`${endpoint}/images?name=setting.png`, {
        headers: { "Content-Type": "application/octet-stream" },
        data: setting,
      })
    ).json());
  const board = await (await page.request.get(storyboard)).json();
  const saved = await page.request.post(storyboard, {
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
      filmPreset: legacyMixed ? undefined : "wide-large",
      shots: ["enters", "leaves"].map((action, i) =>
        legacyMixed && !i
          ? { ...blankShot(), profile: "wan-text@1", prompt: "Fog descends." }
          : {
              ...blankShot(),
              duration: 4,
              profile: "h3-ref2va@1",
              prompt: `<Picture 1> ${action}.`,
              cast: [{ memberId: "rider" }],
              portraitFirst: true,
              inputs: {
                references: [
                  ...(location
                    ? [{ role: "Setting", imageId: location.id }]
                    : []),
                ],
              },
            },
      ),
    },
  });
  expect(saved.ok()).toBeTruthy();
  await page.goto(`${url}?project=${id}`);
  await page.getByRole("button", { name: "Render", exact: true }).click();
  return endpoint;
}

test("H3 promotion freezes the selected fresh retake and edit for a single approved final", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("backend"));
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    const draft = await h3Clip(info.outputPath("draft.mp4"), "512x288", "blue");
    const final = await h3Clip(info.outputPath("final.mp4"), "1024x576", "red");
    for (const n of [1, 2, 3]) generator.outputOverrides.set(n, draft);
    for (const n of [4, 5]) generator.outputOverrides.set(n, final);
    const setting = settingPicture();
    await savedFilm(page, studio.url, false, setting);
    const query = new URL(page.url()).search;
    generator.faults.holdFirst = true;
    await expect(button("Render draft for approval")).toBeEnabled();
    await button("Render draft for approval").click();
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    studio = await restartInGenerate(
      page,
      studio,
      library,
      generator.url,
      query,
    );
    generator.releaseFirst();
    await button("Review cut").click({ timeout: 60000 });
    await expect(page.getByLabel("Draft approval")).toContainText(
      "The five-pair H3 study could not establish",
    );
    expect(generator.submissions).toHaveLength(2);
    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByLabel("Retake shot 1").check();
    await page.getByLabel("Retake seed").selectOption("fresh");
    await button("Render 1 marked shot").click();
    const take = page.getByLabel("Review take");
    await expect(take.getByRole("option")).toHaveCount(2, { timeout: 60000 });
    await take.selectOption({ index: 1 });
    const chosen = await take.inputValue();
    await button("Use this take").click();
    await expect(take.locator("option:checked")).toHaveText(/in cut/, {
      timeout: 60000,
    });
    const draftPlayer = page.getByLabel("Draft player");
    async function apply(action: string) {
      const prior = await draftPlayer.getAttribute("src");
      await button(action).click();
      await expect(draftPlayer).not.toHaveAttribute("src", String(prior), {
        timeout: 60000,
      });
    }
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel("Source offset (frames)").fill("24");
    await apply("Apply source offset");
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel("Trim end (frames)").fill("12");
    await apply("Apply trims");
    await page.getByRole("tab", { name: "Audio" }).click();
    await page.getByText("Adjust sound", { exact: true }).click();
    await page.getByLabel("Gain (dB)").fill("-3");
    await apply("Apply sound");
    await expect(page.getByLabel("Take comparison player")).toHaveAttribute(
      "src",
      /#t=1,4.5$/,
    );
    await expect(button("Render final")).toBeEnabled({ timeout: 60000 });
    studio = await restartInGenerate(
      page,
      studio,
      library,
      generator.url,
      query,
    );
    await button("Review cut").click();
    await expect(take).toHaveValue(chosen);
    expect(generator.submissions).toHaveLength(3);
    generator.faults.holdResponse = true;
    const approval = page.waitForRequest(
      (r) => r.method() === "POST" && r.url().endsWith("/films"),
    );
    await button("Render final").click();
    const request = await approval;
    await expect(page.getByLabel("Rendering monitor")).toBeVisible();
    const repeated = await page.request.post(request.url(), {
      data: request.postDataJSON(),
    });
    expect(repeated.ok()).toBeFalsy();
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(4);
    studio = await restartInGenerate(
      page,
      studio,
      library,
      generator.url,
      query,
    );
    generator.release();
    const duplicate = await page.request.post(
      studio.url + new URL(request.url()).pathname,
      { data: request.postDataJSON() },
    );
    expect(duplicate.ok()).toBeFalsy();
    await button("Review & export").click();
    const film = page.getByLabel("Film player");
    await expect(film).toBeVisible({ timeout: 60000 });
    await expect
      .poll(() =>
        film.evaluate((v: HTMLVideoElement) => [
          v.videoWidth,
          v.videoHeight,
          v.duration,
        ]),
      )
      .toEqual([1024, 576, 7.5]);
    for (const [label, channel] of [
      ["Download film", 0],
      ["Download draft", 2],
    ] as const) {
      const downloaded = page.waitForEvent("download");
      await page.getByRole("link", { name: label }).click();
      const file = info.outputPath(`export-${channel}.mp4`);
      await (await downloaded).saveAs(file);
      const pixels = execFileSync(
        "ffmpeg",
        [
          "-v",
          "error",
          "-xerror",
          "-i",
          file,
          "-vf",
          "scale=1:1",
          "-pix_fmt",
          "rgb24",
          "-f",
          "rawvideo",
          "pipe:1",
        ],
        { timeout: 60000 },
      );
      expect(pixels.length).toBe(180 * 3);
      expect(pixels[channel]).toBeGreaterThan(200);
    }
    await page.getByRole("tab", { name: "Audio" }).click();
    await page.getByText("Adjust sound", { exact: true }).click();
    await expect(page.getByLabel("Gain (dB)")).toHaveValue("-3");
    expect(generator.submissions).toHaveLength(5);
    const [first, second, retake, a, b] = generator.submissions;
    expect(first["129"]).not.toEqual(retake["129"]);
    for (const [before, after] of [
      [retake, a],
      [second, b],
    ]) {
      const expected = structuredClone(before);
      Object.assign(expected["136"].inputs, { width: 1024, height: 576 });
      expect(after["92"].inputs.filename_prefix).not.toBe(
        before["92"].inputs.filename_prefix,
      );
      expected["92"].inputs.filename_prefix =
        after["92"].inputs.filename_prefix;
      expect(after).toEqual(expected);
      expect(generator.inputs.get(String(after["139"].inputs.image))).toEqual(
        setting,
      );
      expect(
        generator.inputs.get(String(after["137"].inputs.image)),
      ).not.toEqual(setting);
    }
    studio = await restartInGenerate(
      page,
      studio,
      library,
      generator.url,
      new URL(page.url()).search,
    );
    await button("Review cut").click();
    await expect(page.getByLabel("Draft player")).toBeVisible();
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    const player = page.getByLabel("Take comparison player");
    await expect(player).toHaveAttribute("src", /#t=1,4.5$/);
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.videoWidth))
      .toBe(1024);
    await player.evaluate((v: HTMLVideoElement) => {
      // Switch before the asynchronous seeked event can update the cut.
      window.addEventListener(
        "click",
        () => {
          v.currentTime = 2.75;
        },
        { capture: true, once: true },
      );
    });
    await button("Show approved draft").click();
    await expect(player).toHaveAttribute("src", new RegExp(chosen));
    await expect
      .poll(() =>
        player.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.currentTime]),
      )
      .toEqual([512, 2.75]);
    await button("Show final").click();
    await expect
      .poll(() =>
        player.evaluate((v: HTMLVideoElement) => [v.videoWidth, v.currentTime]),
      )
      .toEqual([1024, 2.75]);
  } finally {
    generator.releaseFirst();
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});

test("approval rejects an obsolete edit or saved revision before submitting any final", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    const clip = await h3Clip(info.outputPath("d.mp4"), "512x288", "blue");
    for (const n of [1, 2]) generator.outputOverrides.set(n, clip);
    const project = await savedFilm(page, studio.url);
    await button("Render draft for approval").click();
    await button("Review cut").click({ timeout: 60000 });
    const endpoint = `${project}/films`;
    const current = async (): Promise<Cut> =>
      (await (await page.request.get(endpoint)).json()).current;
    const draft = await current();
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel("Trim start (frames)").fill("8");
    await button("Apply trims").click();
    await expect
      .poll(async () => (await current()).id, { timeout: 60000 })
      .not.toBe(draft.id);
    const edited = await current();
    const stale = (cut: Cut) =>
      page.request.post(endpoint, {
        data: {
          action: "promote",
          cutId: cut.id,
          jobId: cut.id,
          revision: cut.board.revision,
        },
      });
    expect((await stale(draft)).ok()).toBeFalsy();
    const board = edited.board;
    board.shots[0].prompt = "<Picture 1> glances back.";
    expect(
      (await page.request.post(`${project}/storyboard`, { data: board })).ok(),
    ).toBeTruthy();
    await button("Render final").click();
    await expect(page.getByRole("alert")).toContainText(
      /latest saved storyboard/,
    );
    expect((await stale(edited)).ok()).toBeFalsy();
    await page.reload();
    await button("Review & export").click();
    await expect(page.getByLabel("Draft approval")).toContainText(
      /latest storyboard/,
    );
    await expect(button("Render final")).toHaveCount(0);
    expect(generator.submissions).toHaveLength(2);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("failed final submission keeps both cuts and retries just that approved shot", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    const draft = await h3Clip(info.outputPath("draft.mp4"), "512x288", "blue");
    const final = await h3Clip(info.outputPath("final.mp4"), "1024x576", "red");
    for (const n of [1, 2, 5, 8]) generator.outputOverrides.set(n, final);
    for (const n of [3, 4, 7]) generator.outputOverrides.set(n, draft);
    generator.faults.rejectSubmission = 6;
    const endpoint = await savedFilm(page, studio.url);
    await button("Render final now").click();
    await button("Review cut").click({ timeout: 60000 });
    const film = page.getByLabel("Film player");
    const previous = await film.getAttribute("src");
    await button("Render").click();
    await button("Render draft").click();
    await button("Review cut").click({ timeout: 60000 });
    const playing = page.getByLabel("Draft player");
    const retained = await playing.getAttribute("src");
    const blocked = await page.request.post(`${endpoint}/films`, {
      data: { action: "remove-cut", cutId: 1 },
    });
    expect(blocked.status()).toBe(400);
    expect(await blocked.text()).toContain("retained");
    const approval = page.waitForRequest(
      (r) => r.method() === "POST" && r.url() === `${endpoint}/films`,
    );
    await button("Render final").click();
    const data = (await approval).postDataJSON();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      "Generator rejected shot",
      { timeout: 60000 },
    );
    expect(
      (await page.request.post(`${endpoint}/films`, { data })).status(),
    ).toBe(400);
    await button("Review & export").click();
    await expect(film).toHaveAttribute("src", String(previous));
    await expect(playing).toHaveAttribute("src", String(retained));
    await button("Render").click();
    await button("Retry final").click();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      "1024 × 576",
      { timeout: 60000 },
    );
    await expect(
      page.getByLabel("Film job", { exact: true }).getByRole("alert"),
    ).toContainText(/512 × 288/, { timeout: 15000 });
    await button("Retry final").click();
    await button("Review cut").click({ timeout: 60000 });
    await expect(film).not.toHaveAttribute("src", String(previous));
    await expect(
      page.getByRole("link", { name: "Play previous cut" }),
    ).toHaveAttribute("href", String(previous));
    await expect(playing).toHaveAttribute("src", String(retained));
    expect(generator.submissions).toHaveLength(8);
    expect(generator.submissions[6]["129"]).toEqual(
      generator.submissions[3]["129"],
    );
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel("Review shot").selectOption({ index: 1 });
    await expect(button("Show approved draft")).toBeVisible();
    const current = async (): Promise<Cut> =>
      (await (await page.request.get(`${endpoint}/films`)).json()).current;
    const completed = await current();
    generator.outputOverrides.set(9, final);
    await button("Storyboard").click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("<Picture 1> walks in.");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await button("Render").click();
    await button("Preview corrections").click();
    await expect(
      page.getByLabel("Correction preview").getByRole("listitem"),
    ).toHaveText([/Shot 1.*Render/, /Shot 2.*Reuse/]);
    await button("Apply corrections").click();
    await expect
      .poll(async () => (await current()).board.revision, { timeout: 60000 })
      .toBe(2);
    const corrected = await current();
    expect(corrected.takeIds[0]).not.toBe(completed.takeIds[0]);
    expect(corrected.takeIds[1]).toBe(completed.takeIds[1]);
    expect(generator.submissions).toHaveLength(9);
    expect(generator.submissions[8]["136"].inputs).toMatchObject({
      width: 1024,
      height: 576,
      prompt: "<Picture 1> walks in.",
    });
    await button("Review & export").click();
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await expect(button("Show approved draft")).toBeVisible();
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("draft corrections ignore a reference rename and send changed picture bytes only for their shot", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    const clip = await h3Clip(info.outputPath("d.mp4"), "512x288", "blue");
    for (const n of [1, 2, 4]) generator.outputOverrides.set(n, clip);
    generator.outputOverrides.set(3, Buffer.from("failed replacement"));
    const endpoint = await savedFilm(page, studio.url);
    const current = async (): Promise<Cut> =>
      (await (await page.request.get(`${endpoint}/films`)).json()).current;
    await button("Render draft").click();
    await button("Review cut").click({ timeout: 60000 });
    await page.getByRole("tab", { name: "Compare & trim" }).click();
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
      await button("Render").click();
      await button("Preview corrections").click();
    };
    const board = original.board;
    const rider = board.cast?.[0].defaultPortraitId;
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
    const bytes = settingPicture();
    const replacement = await (
      await page.request.post(`${endpoint}/images?name=cyclist.png`, {
        headers: { "Content-Type": "application/octet-stream" },
        data: bytes,
      })
    ).json();
    renamed.board.cast?.[0].portraitIds.push(replacement.id);
    renamed.board.shots[1].cast = [
      { memberId: "rider", portraitId: replacement.id },
    ];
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
    await button("Render").click();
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
    const clip = await h3Clip(info.outputPath("equal.mp4"), "512x288", "blue");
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
    await button("Render").click();
    await expect(
      page.getByLabel("Film summary", { exact: true }),
    ).toContainText("Same size");
    await button("Render draft").click();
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
    await button("Render final").click();
    await button("Review cut").click({ timeout: 60000 });
    await expect(page.getByLabel("Film player")).toBeVisible({
      timeout: 60000,
    });
    await expect(page.getByLabel("Draft player")).toBeVisible();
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
    const draft = page.getByRole("button", {
      name: "Render draft",
      exact: true,
    });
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
    const clip = await h3Clip(info.outputPath("d.mp4"), "512x384", "blue");
    generator.outputOverrides.set(1, clip);
    generator.outputOverrides.set(2, clip);
    await savedFilm(page, studio.url);
    await page.getByLabel("Generation quality").selectOption("custom");
    await page.getByLabel("Width (px)").fill("1151");
    await page.getByLabel("Height (px)").fill("866");
    await page.getByLabel("Film frame rate").fill("16");
    const summary = page.getByLabel("Film summary", { exact: true });
    await expect(summary).toContainText("Final 1152 × 864 · 16 fps · 4:3");
    await expect(summary).toContainText("Draft 512 × 384 · 4:3");
    await expect(button("Render draft")).toBeDisabled();
    await button("Storyboard").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await button("Render").click();
    await button("Render draft").click();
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
    await button("Render").click();
    await expect(summary).toContainText("Final 1152 × 864 · 16 fps · 4:3");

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
  generator.faults.freeVram = -1;
  generator.outputOverrides.set(
    1,
    await h3Clip(info.outputPath("s.mp4"), "512x288", "red", true),
  );
  generator.outputOverrides.set(
    2,
    await h3Clip(info.outputPath("d.mp4"), "512x288", "blue"),
  );
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    await savedFilm(page, studio.url);
    const summary = page.getByLabel("Film summary", { exact: true });
    await expect(summary).toContainText("2 shots · 8 s");
    await expect(summary).toContainText("Draft 512 × 288 · 16:9");
    await expect(summary).toContainText("Final 1024 × 576 · 24 fps · 16:9");
    await page
      .getByRole("button", { name: "Render draft", exact: true })
      .click();
    const job = page.getByLabel("Film job", { exact: true });
    await expect(job).toContainText("Draft · Rendering film");
    await expect(job).toContainText("Active shot 1");
    await expect(job).toContainText("Elapsed");
    await expect(job).toContainText("Peak VRAM · Unavailable");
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
    generator.outputOverrides.set(
      3,
      await wanClip(info.outputPath("w.mp4"), "288:512", 17),
    );
    generator.outputOverrides.set(
      4,
      await h3Clip(info.outputPath("d.mp4"), "288x512", "blue"),
    );
    await savedFilm(page, studio.url, true);
    await expect(button("Render draft")).toBeDisabled();
    await expect(
      page.getByLabel("Film summary", { exact: true }),
    ).toContainText("Choose and save a film aspect ratio");
    await button("Render final now").click();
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
    await button("Render").click();
    const summary = page.getByLabel("Film summary", { exact: true });
    await expect(summary).toContainText("Draft 288 × 512 · 9:16");
    await expect(summary).toContainText("Final 576 × 1024 · 16 fps · 9:16");
    await button("Render draft").click();
    await button("Review & export").click();
    const draft = page.getByLabel("Draft player");
    await expect(draft).toBeVisible({ timeout: 60000 });
    await page.getByRole("tab", { name: "Compare & trim" }).click();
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
