import { expect, test, type Page } from "@playwright/test";
import { generateFilm, restartInGenerate, startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}
async function addShot(page: Page, prompt: string, continuation = false) {
  await button(page, "Add shot").click();
  if (continuation) {
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Planned workflow").selectOption("wan-opening@1");
    await page
      .getByRole("combobox", { name: "Transition", exact: true })
      .selectOption("continue");
  }
  await page
    .getByRole("textbox", { name: "Render prompt", exact: true })
    .fill(prompt);
  await page.getByLabel("Cut duration (seconds)", { exact: true }).fill("1");
}
test("cancelling a replacement survives restart, finishes only the active shot and keeps the previous film", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("generator"));
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Journey");
    await page.getByLabel("Full H3 takes").uncheck();
    await button(page, "Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await addShot(page, "Cyclist arrives");
    await button(page, "Save storyboard").click();
    await generateFilm(page);
    await button(page, "Review & export").click();
    const player = page.getByLabel("Film player");
    await expect(player).toBeVisible({ timeout: 30000 });
    const original = await player.getAttribute("src");
    if (!original) throw Error("Missing original film");
    await button(page, "Storyboard").click();
    await addShot(page, "Cyclist dismounts", true);
    await addShot(page, "Station interior");
    await button(page, "Save storyboard").click();
    generator.faults.holdSecond = true;
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(2);
    const job = page.getByRole("region", { name: "Film job" });
    const cancel = button(page, "Cancel remaining shots");
    await expect(cancel).toBeVisible();
    page.once("dialog", async (dialog) => {
      await dialog.dismiss();
    });
    await cancel.click();
    await expect(button(page, "Pause after active shot")).toBeEnabled();
    page.once("dialog", async (dialog) => {
      await dialog.accept();
    });
    await cancel.click();
    await expect(job).toContainText("Cancelling after the active shot");
    await expect(button(page, "Render final now")).toBeHidden();
    await expect(button(page, "Render")).toHaveAccessibleDescription(
      "Cancelling",
    );
    const query = new URL(page.url()).search;
    studio = await restartInGenerate(
      page,
      studio,
      library,
      generator.url,
      query,
    );
    await expect(job).toContainText("Cancelling after the active shot");
    generator.release();
    await expect(job).toContainText("Film cancelled", { timeout: 30000 });
    await expect(job).toContainText("1 of 3 shots completed");
    await expect(page.getByLabel("Rendered shot 1")).toBeVisible();
    await expect(button(page, "Render final now")).toBeEnabled();
    await button(page, "Review & export").click();
    await expect(player).toHaveAttribute("src", original);
    await player.evaluate((video: HTMLVideoElement) => video.play());
    await expect
      .poll(() =>
        player.evaluate((video: HTMLVideoElement) => video.currentTime),
      )
      .toBeGreaterThan(0);
    expect(generator.submissions).toHaveLength(2);
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});

test("cancelling a paused film is final across restart, repeated requests and a new run", async ({
  page,
}, info) => {
  test.setTimeout(240000);
  const generator = await startGenerator(
    info.outputPath("generator"),
    false,
    true,
  );
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Walk");
    await page.getByLabel("Full H3 takes").uncheck();
    await button(page, "Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    for (const prompt of ["Trees", "Stream", "Meadow"])
      await addShot(page, prompt);
    await button(page, "Save storyboard").click();
    await generateFilm(page);
    await button(page, "Pause after active shot").click();
    const job = page.getByRole("region", { name: "Film job" });
    await expect(job).toContainText("Pausing after the active shot");
    generator.release();
    await expect(job).toContainText("Paused", { timeout: 30000 });
    const query = new URL(page.url()).search;
    const endpoint =
      "/api/projects/" +
      new URL(page.url()).searchParams.get("project") +
      "/films";
    const { latest } = await (
      await page.request.get(studio.url + endpoint)
    ).json();
    const data = { action: "cancel", cutId: latest.id };
    page.once("dialog", async (dialog) => {
      await dialog.accept();
    });
    await button(page, "Cancel remaining shots").click();
    await expect(job).toContainText("Film cancelled");
    studio = await restartInGenerate(
      page,
      studio,
      library,
      generator.url,
      query,
    );
    await expect(job).toContainText("Film cancelled");
    await expect(button(page, "Resume film")).toHaveCount(0);
    const repeated = await page.request.post(studio.url + endpoint, { data });
    expect(repeated.ok()).toBe(true);
    expect((await repeated.json()).latest.status).toBe("cancelled");
    await button(page, "Render final now").click();
    await expect(job).toContainText("Film complete", { timeout: 30000 });
    expect(generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
      "Trees",
      "Trees",
      "Stream",
      "Meadow",
    ]);
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});

test("cancelling before the first shot leaves another project running and keeps the last cut across restart", async ({
  page,
  context,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("generator"));
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Train");
    await page.getByLabel("Full H3 takes").uncheck();
    await button(page, "Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await addShot(page, "Arrival");
    await addShot(page, "Departure");
    await button(page, "Save storyboard").click();
    await generateFilm(page);
    await button(page, "Review & export").click();
    const player = page.getByLabel("Film player");
    await expect(player).toBeVisible({ timeout: 30000 });
    const original = await player.getAttribute("src");
    if (!original) throw Error("Missing original film");

    const other = await context.newPage();
    await other.goto(studio.url);
    await other.getByLabel("Project name").fill("Harbour");
    await other.getByLabel("Full H3 takes").uncheck();
    await button(other, "Create project").click();
    await other
      .getByRole("button", { name: "Storyboard", exact: true })
      .click();
    await other.getByLabel("Project workflow").selectOption("wan-text@1");
    await addShot(other, "Sunset");
    await button(other, "Save storyboard").click();
    generator.faults.holdMedia = true;
    await generateFilm(other);
    await expect
      .poll(() => generator.mediaRequests, { timeout: 30000 })
      .toBe(3);

    await generateFilm(page);
    await button(page, "Storyboard").click();
    await button(page, "Move up").click();
    await button(page, "Save storyboard").click();
    await expect(page.getByText("Saved revision 2")).toBeVisible();
    await button(page, "Render").click();
    page.once("dialog", (dialog) => dialog.accept());
    await button(page, "Cancel remaining shots").click();
    const job = page.getByRole("region", { name: "Film job" });
    await expect(job).toContainText("Film cancelled");
    generator.release();
    await button(other, "Review & export").click();
    await expect(other.getByLabel("Film player")).toBeVisible({
      timeout: 30000,
    });

    const query = new URL(page.url()).search;
    studio = await restartInGenerate(
      page,
      studio,
      library,
      generator.url,
      query,
    );
    await expect(job).toContainText("Film cancelled");
    await button(page, "Review & export").click();
    await expect(player).toHaveAttribute("src", original);
    expect(generator.submissions).toHaveLength(3);
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});

test("cancelling while paused keeps already blocked continuations stopped on recheck", async ({
  page,
}, info) => {
  test.setTimeout(180000);
  const generator = await startGenerator(info.outputPath("generator"));
  generator.faults.dropResponse = true;
  generator.faults.unavailableQueue = true;
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Cancelled journey");
    await page.getByLabel("Full H3 takes").uncheck();
    await button(page, "Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await addShot(page, "Cyclist arrives");
    await addShot(page, "Cyclist dismounts", true);
    await addShot(page, "Platform");
    await button(page, "Save storyboard").click();
    await generateFilm(page);
    await button(page, "Pause after active shot").click();
    await expect(button(page, "Recheck shot 1")).toBeVisible({
      timeout: 30000,
    });
    page.once("dialog", (d) => d.accept());
    await button(page, "Cancel remaining shots").click();
    const job = page.getByRole("region", { name: "Film job" });
    await expect(job).toContainText("Film cancelled");
    generator.faults.revealHistory = true;
    generator.faults.dropResponse = false;
    await button(page, "Recheck shot 1").click();
    await expect(job).toContainText("1 of 3 shots completed", {
      timeout: 30000,
    });
    await button(page, "Job details").click();
    await expect(job.getByRole("listitem").nth(1)).toContainText(
      /Cancelled|Blocked/,
    );
    expect(generator.submissions).toHaveLength(1);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("rechecking an uncertain shot recovers its take without reviving cancelled continuations", async ({
  page,
}, info) => {
  test.setTimeout(240000);
  const generator = await startGenerator(
    info.outputPath("generator"),
    false,
    true,
  );
  generator.faults.dropResponse = true;
  generator.faults.unavailableQueue = true;
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Journey");
    await page.getByLabel("Full H3 takes").uncheck();
    await button(page, "Create project").click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await addShot(page, "Cyclist arrives");
    await addShot(page, "Cyclist dismounts", true);
    await button(page, "Save storyboard").click();
    await generateFilm(page);
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(1);
    page.once("dialog", (dialog) => dialog.accept());
    await button(page, "Cancel remaining shots").click();
    const job = page.getByRole("region", { name: "Film job" });
    await expect(job).toContainText("Cancelling after the active shot");
    generator.release();
    await expect(job).toContainText("Film cancelled", { timeout: 30000 });
    generator.faults.revealHistory = true;
    await button(page, "Recheck shot 1").click();
    await expect(job).toContainText("1 of 2 shots completed", {
      timeout: 30000,
    });
    await expect(job).toContainText("Film cancelled");
    await expect(page.getByLabel("Rendered shot 1")).toBeVisible();
    expect(generator.submissions).toHaveLength(1);
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});
