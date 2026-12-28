import { DatabaseSync } from "node:sqlite";
import { expect } from "@playwright/test";
import { audioPeaks } from "./cyclist.ts";
import type { Cut } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";
import { frameNumbers, h3Clip, wanClip } from "./footage.ts";
import {
  test,
  beats,
  rider,
  station,
  plan,
  mockDraft,
  piratePlan,
  pirateClips,
} from "./planning-fixture.ts";

test("Make a first cut renders the pirate draft after the filmmaker closes the browser", async ({
  page,
  studio,
}) => {
  studio.reply = piratePlan;
  const { generator } = studio;
  generator.faults.holdFirst = true;
  await pirateClips(generator);
  const scenario =
    "A 20-second film. A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.";
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const url = page.url();
  await page.getByLabel("Scenario").fill(scenario);
  await expect(page.getByText(/Guided target.*20 s.*scenario/)).toBeVisible();
  await expect(
    page.getByRole("radio", { name: "Show me the storyboard first" }),
  ).toBeChecked();
  await expect(page.getByLabel("First cut mode")).toBeHidden();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await expect(page.getByRole("button", { name: "Plan shots" })).toBeHidden();
  expect(generator.submissions).toHaveLength(0);
  const summary = page.getByLabel("First cut settings");
  await expect(summary).toContainText(
    /Draft 512 × 288.*Final 1024 × 576.*24 fps/,
  );
  const context = page.context();
  await expect(page.getByLabel("First cut mode")).toHaveValue("draft");
  try {
    await page
      .getByRole("button", { name: "Render draft", exact: true })
      .click();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      /Planning|Preparing references/,
    );
    await page.close();
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
  } finally {
    generator.releaseFirst();
  }
  await expect
    .poll(() => generator.submissions.length, { timeout: 60000 })
    .toBe(6);
  const reopened = await context.newPage();
  await reopened.goto(url);
  await reopened
    .getByRole("button", { name: "Storyboard", exact: true })
    .click();
  await expect(
    reopened.getByText("Character · Captain", { exact: true }),
  ).toBeVisible();
  await expect(reopened.getByText("Total cut length · 20 s")).toBeVisible();
  await reopened.getByRole("button", { name: "Review & export" }).click();
  const player = reopened.getByLabel("Draft player");
  await expect(player).toBeVisible({ timeout: 60000 });
  const src = await player.evaluate(async (v: HTMLVideoElement) => {
    await v.play();
    return v.currentSrc;
  });
  const mp4 = await reopened.request.get(src);
  expect(
    Math.abs(frameNumbers(await mp4.body()).length - 480),
  ).toBeLessThanOrEqual(1);
  expect(generator.submissions).toHaveLength(6);
  await expect(
    reopened.getByRole("button", { name: "Render final" }),
  ).toBeEnabled();
  const shots = generator.submissions.slice(2).map((g) => g["136"].inputs);
  expect(shots[0].prompt).toContain("spots a sail");
  expect(shots[1].prompt).toContain("extends a brass telescope");
  expect(shots[2].prompt).toContain("looks through the extended telescope");
  expect(shots[2].prompt).toContain("Telescope length is long");
  expect(shots[3].prompt).toContain("sees another ship");
  for (const shot of shots)
    expect(shot).toMatchObject({ width: 512, height: 288 });
  await reopened.getByLabel("Review shot").selectOption({ index: 1 });
  await reopened.getByLabel("Trim end (frames)").fill("24");
  await reopened.getByRole("button", { name: "Apply trims" }).click();
  await expect(
    reopened
      .getByText(
        /keep .*extends a brass telescope.*inside the selected interval/i,
      )
      .first(),
  ).toBeVisible();
  expect(generator.submissions).toHaveLength(6);
});

test("Make a first cut waits for review and promotes the saved draft after restart", async ({
  page,
  studio,
}, info) => {
  test.setTimeout(300000);
  const { generator } = studio;
  const draft = await h3Clip(info.outputPath("draft.mp4"), "512x288", "blue");
  const final = await h3Clip(info.outputPath("final.mp4"), "1024x576", "red");
  for (const n of [3, 4]) generator.outputOverrides.set(n, draft);
  for (const n of [5, 6]) generator.outputOverrides.set(n, final);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits on the bench.");
  await page
    .getByLabel("First cut mode")
    .selectOption({ label: "Draft for approval" });
  await button("Render draft for approval").click();
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    "Ready for review",
    { timeout: 60000 },
  );
  const job = page.getByLabel("Film job", { exact: true });
  await expect(job).toContainText(/Elapsed.*Peak VRAM · 6 KiB/);
  await studio.restart();
  await button("Review & export").click();
  await expect(page.getByLabel("Draft player")).toBeVisible();
  expect(generator.submissions).toHaveLength(4);
  generator.faults.freeVram = 4096;
  await button("Render final").click();
  const film = page.getByLabel("Film player");
  await expect(film).toBeVisible({ timeout: 60000 });
  const src = await film.evaluate(async (v: HTMLVideoElement) => {
    await v.play();
    return v.currentSrc;
  });
  const mp4 = await page.request.get(src);
  expect(frameNumbers(await mp4.body())).toHaveLength(480);
  expect(generator.submissions).toHaveLength(6);
  for (const i of [2, 3]) {
    const shot = generator.submissions[i];
    const result = generator.submissions[i + 2];
    expect(result["129"]).toEqual(shot["129"]);
    expect(result["136"].inputs).toMatchObject({
      prompt: shot["136"].inputs.prompt,
      width: 1024,
      height: 576,
    });
  }
  await expect(page.getByLabel("Draft player")).toBeVisible();
  await button("Render").click();
  await expect(job).toContainText(/Elapsed.*Peak VRAM · 4 KiB/);
  await button("Job details").click();
  await expect(page.getByRole("dialog")).toContainText(
    /Draft · \d\d:\d\d:\d\d · Peak VRAM 6 KiB/,
  );
});

test("mixed cyclist first cut retries the failed final source and opens on its displayed frame", async ({
  page,
  studio,
}, info) => {
  test.setTimeout(300000);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const opening = {
    ...rider,
    role: "Opening image",
    subject: "Station exterior",
  };
  const outline = [
    {
      ...beats[0],
      duration: 5,
      action: "Cyclist brakes",
      profile: "wan-opening@1",
      pictures: [opening],
    },
    {
      ...beats[0],
      duration: 5,
      action: "Cyclist dismounts",
      profile: "wan-opening@1",
      pictures: [],
      continuePrevious: true,
    },
    beats[1],
  ];
  studio.reply = (request) => {
    const result = plan(request, outline);
    if (!result.shots) return result;
    return {
      shots: result.shots.map((shot, i) =>
        shot.profile === "wan-opening@1"
          ? {
              ...shot,
              prompt: shot.action,
              inputs: { references: request.beats[i].references },
            }
          : shot,
      ),
    };
  };
  const { generator } = studio;
  const { submissions, outputOverrides } = generator;
  outputOverrides.set(
    3,
    await wanClip(info.outputPath("draft.mp4"), "512:288"),
  );
  outputOverrides.set(
    5,
    await h3Clip(info.outputPath("d.mp4"), "512x288", "blue"),
  );
  generator.faults.rejectSubmission = 6;
  outputOverrides.set(
    7,
    await h3Clip(info.outputPath("final.mp4"), "1024x576", "blue"),
  );
  outputOverrides.set(
    8,
    await wanClip(info.outputPath("approach.mp4"), "1024:576"),
  );
  await page.getByLabel("Project workflow").selectOption("");
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist brakes, dismounts and sits on a bench.");
  await page.getByText("Film format", { exact: true }).click();
  await page.getByLabel("Film frame rate").fill("24");
  const mode = page.getByLabel("First cut mode");
  await expect(mode).toBeVisible();
  await mode.selectOption({ label: "Draft for approval" });
  await button("Render draft for approval").click();
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    "Ready for review",
    { timeout: 60000 },
  );
  await button("Review cut").click();
  const endpoint = new URL(
    `/api/projects/${new URL(page.url()).searchParams.get("project")}`,
    page.url(),
  );
  const state = async (): Promise<{ current: Cut; latest: Cut }> =>
    (await page.request.get(`${endpoint}/films`)).json();
  const draft = (await state()).current;
  expect(draft.target).toEqual({ width: 1024, height: 576, fps: 24 });
  expect(submissions).toHaveLength(5);
  await button("Render final").click();
  await button("Render").click();
  await expect(button("Retry final")).toBeEnabled({ timeout: 60000 });
  const failed = (await state()).latest;
  expect(submissions).toHaveLength(7);
  expect(submissions[6]["136"]).toBeDefined();
  await button("Retry final").click();
  await button("Review cut").click({ timeout: 60000 });
  const film = page.getByLabel("Film player");
  await expect(film).toBeVisible();
  await expect
    .poll(() =>
      film.evaluate((v: HTMLVideoElement) => [
        v.videoWidth,
        v.videoHeight,
        v.duration,
      ]),
    )
    .toEqual([1024, 576, 20]);
  const [start, middle, end] = await audioPeaks(page);
  expect(start).toBeLessThan(0.001);
  expect(middle).toBeLessThan(0.001);
  expect(end).toBeGreaterThan(0.05);
  const { current } = await state();
  expect(current.takeIds[2]).toBe(failed.takeIds[2]);
  expect(current.approvedDraftId).toBe(draft.id);
  const takes: Take[] = await (
    await page.request.get(`${endpoint}/takes`)
  ).json();
  const selected = current.takeIds.map((id) => takes.find((t) => t.id === id));
  expect(selected.map((t) => t?.draftTakeId)).toEqual(draft.takeIds);
  expect(selected[1]?.continuation).toMatchObject({
    takeId: current.takeIds[0],
    frame: 79,
  });
  expect(selected[2]?.continuation).toBeUndefined();
  expect(submissions).toHaveLength(9);
  expect(submissions[7]["10"]).toEqual(submissions[2]["10"]);
  expect(submissions[8]["10"]).toEqual(submissions[3]["10"]);
  expect(submissions[6]["129"]).toEqual(submissions[4]["129"]);
  expect(submissions[7]["15"]).toEqual(submissions[2]["15"]);
  expect(submissions[6]["137"]).toEqual(submissions[4]["137"]);
  const png = generator.inputs.get(String(submissions[8]["15"].inputs.image));
  expect(frameNumbers(png ?? Buffer.alloc(0))).toEqual([79]);
  const downloaded = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download film" }).click();
  const file = info.outputPath("cyclist.mp4");
  await (await downloaded).saveAs(file);
  const frames = frameNumbers(file);
  expect(frames).toHaveLength(480);
  expect(frames.slice(117, 121)).toEqual([78, 78, 79, 79]);
});

test("Make a first cut keeps the brief, output and completed references when the next image fails", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  generator.faults.rejectSetting = true;
  const scenario = "A cyclist enters the station and sits on the bench.";
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("Scenario").fill(scenario);
  await page.getByText("Film format", { exact: true }).click();
  await page.getByLabel("Aspect ratio").selectOption("portrait");
  await page.getByLabel("Film frame rate").fill("16");
  await expect(page.getByLabel("First cut settings")).toContainText(
    /Draft 288 × 512.*Final 576 × 1024.*16 fps/,
  );
  await button("Render draft").click();
  const job = page.getByLabel("Film job", { exact: true });
  await expect(job).toContainText(
    /Preparing references.*Setting generation failed.*Create.*Make a first cut/s,
    { timeout: 30000 },
  );
  await button("Storyboard").click();
  await button("Open library").click();
  await expect(button("Cyclist")).toBeVisible();
  await studio.restart();
  await button("Render").click();
  await expect(job).toContainText(/Setting generation failed/);
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await expect(page.getByLabel("Scenario")).toHaveValue(scenario);
  await expect(page.getByLabel("First cut settings")).toContainText(
    /Draft 288 × 512.*Final 576 × 1024.*16 fps/,
  );
  generator.faults.rejectSetting = false;
  await mockDraft(generator, "288x512");
  studio.reply = (request) =>
    request.stage === "outline" ? {} : plan(request);
  await button("Render draft").click();
  await expect(button("Review cut")).toBeVisible({ timeout: 60000 });
  expect(generator.submissions).toHaveLength(4);
  expect(generator.submissions[1]["5"].inputs.text).toContain(station.details);
  await button("Storyboard").click();
  await expect(
    page.getByText("Setting · Station", { exact: true }),
  ).toBeVisible();
});

test("Make a first cut stops for a concurrent locked storyboard without submitting video", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.holdFirst = true;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("Scenario").fill("A cyclist arrives.");
  try {
    await button("Render draft").click();
    const other = await page.context().newPage();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      "Preparing references",
      { timeout: 30000 },
    );
    await other.goto(page.url());
    const edit = (name: string) =>
      other.getByRole("button", { name, exact: true });
    await expect(edit("Render")).toHaveAttribute("aria-current", "step");
    await edit("Create").click();
    await edit("Build storyboard manually").click();
    await edit("Add first shot").click();
    await other
      .getByLabel("Render prompt", { exact: true })
      .fill("Keep my opening.");
    await edit("Lock shot").click();
    await edit("Save storyboard").click();
    await expect(other.getByLabel("Storyboard status")).toContainText(
      "Saved revision 2",
    );
    await other.close();
  } finally {
    generator.releaseFirst();
  }
  const alert = page.getByLabel("Film job", { exact: true }).getByRole("alert");
  await expect(alert).toContainText(/storyboard changed.*Reload/i, {
    timeout: 30000,
  });
  await expect(alert).not.toContainText("Make a first cut");
  await page.reload();
  await expect(button("Render")).toHaveAttribute("aria-current", "step");
  await button("Storyboard").click();
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    "Keep my opening.",
  );
  await expect(button("Unlock shot")).toBeVisible();
  await button("Create").click();
  await expect(
    page.getByRole("radio", { name: "Make a first cut" }),
  ).toHaveCount(0);
  expect(generator.submissions.every((graph) => !!graph["113"])).toBe(true);
});

test("Make a first cut recovers the accepted reference after a studio restart without replanning", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.holdFirst = true;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const scenario = "A cyclist enters a station.";
  await mockDraft(generator);
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("Scenario").fill(scenario);
  try {
    await button("Render draft").click();
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    studio.reply = (request) =>
      request.stage === "outline" ? {} : plan(request);
    await studio.restart();
    await button("Render").click();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      /Preparing references/,
    );
    generator.releaseFirst();
    await button("Review cut").click({ timeout: 30000 });
    await expect(page.getByLabel("Draft player")).toBeVisible();
    expect(generator.submissions).toHaveLength(4);
    expect(generator.submissions[1]["5"].inputs.text).toContain(
      station.details,
    );
  } finally {
    generator.releaseFirst();
  }
});

test("an interrupted legacy reference batch requires review before retry", async ({
  page,
  studio,
}, info) => {
  const { generator } = studio;
  generator.faults.holdFirst = true;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("Scenario").fill("A cyclist enters a station.");
  try {
    await button("Render draft").click();
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    await studio.restart(() => {
      // Older studios persisted only the stage while ComfyUI processed an image.
      const db = new DatabaseSync(info.outputPath("library", "library.sqlite"));
      try {
        db.exec(`UPDATE cuts SET record=json_remove(record,
          '$.firstCut.reference', '$.firstCut.references')`);
      } finally {
        db.close();
      }
    });
    await button("Render").click();
    await expect(page.getByLabel("Film job", { exact: true })).toContainText(
      "Check ComfyUI for unfinished work",
    );
    expect(generator.submissions).toHaveLength(1);
  } finally {
    generator.releaseFirst();
  }
});

test("a lost reference submission can only recheck the original job after restart", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.dropResponse = true;
  await mockDraft(generator);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("Scenario").fill("A cyclist enters a station.");
  await button("Render draft").click();
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    "No matching job",
    { timeout: 30000 },
  );
  await studio.restart();
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await expect(button("Render draft")).toBeDisabled();
  const url = new URL(page.url());
  const endpoint = `${url.origin}/api/projects/${url.searchParams.get("project")}`;
  const duplicate = await page.request.post(
    `${endpoint}/storyboard/references`,
    {
      data: { Character: rider.details, Setting: station.details },
    },
  );
  expect(duplicate.ok()).toBeFalsy();
  expect(await duplicate.text()).toContain("Recheck");
  await button("Render").click();
  expect(generator.submissions).toHaveLength(1);
  generator.faults.dropResponse = false;
  generator.faults.revealHistory = true;
  await button("Recheck reference").click();
  await button("Review cut").click({ timeout: 60000 });
  await expect(page.getByLabel("Draft player")).toBeVisible();
  expect(generator.submissions).toHaveLength(4);
});

test("pause finishes only the active reference and resumes after restart", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.holdFirst = true;
  await mockDraft(generator);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const job = page.getByLabel("Film job", { exact: true });
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("Scenario").fill("A cyclist enters a station.");
  await button("Render draft").click();
  try {
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    await expect(button("Pause after active task")).toBeEnabled();
    await button("Pause after active task").click();
    await expect(job).toContainText("Pausing");
    await studio.restart();
    await button("Render").click();
    await expect(job).toContainText("Pausing");
  } finally {
    generator.releaseFirst();
  }
  await expect(job).toContainText("Paused", { timeout: 30000 });
  await studio.restart();
  await button("Render").click();
  await expect(job).toContainText("Paused");
  await expect(job).toContainText("1 of 2 references ready");
  expect(generator.submissions).toHaveLength(1);
  await button("Resume film").click();
  await button("Review cut").click({ timeout: 60000 });
  await expect(page.getByLabel("Draft player")).toBeVisible();
  expect(generator.submissions).toHaveLength(4);
});

test("cancel during a reference survives restart and keeps only the active image", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.holdFirst = true;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const job = page.getByLabel("Film job", { exact: true });
  await button("Create").click();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("Scenario").fill("A cyclist enters a station.");
  await button("Render draft").click();
  try {
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    await expect(button("Cancel preparation")).toBeEnabled();
    page.once("dialog", (dialog) => dialog.accept());
    await button("Cancel preparation").click();
    await expect(job).toContainText("Cancelling");
    await studio.restart();
    await button("Render").click();
    await expect(job).toContainText("Cancelling");
  } finally {
    generator.releaseFirst();
  }
  await expect(job).toContainText("Film cancelled", { timeout: 30000 });
  await studio.restart();
  await button("Render").click();
  await expect(job).toContainText("Film cancelled");
  await expect(button("Resume film")).toHaveCount(0);
  await button("Storyboard").click();
  await button("Open library").click();
  await expect(button("Cyclist")).toBeVisible();
  expect(generator.submissions).toHaveLength(1);
});
