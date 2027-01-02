import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import {
  openStandaloneTestRender,
  generateFilm,
  startStudio,
} from "./studio.ts";
import { startGenerator } from "./generator.ts";

function centerPixels(file: string) {
  return execFileSync(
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
}

test("a Wan continuation consumes the last visible source frame and exports it at the join", async ({
  page,
}, info) => {
  const generator = await startGenerator(
    info.outputPath("generator"),
    false,
    true,
  );
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Station");
    await page.getByLabel("Full H3 takes").uncheck();
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    const add = page.getByRole("button", { name: "Add shot", exact: true });
    const workflow = page.getByLabel("Planned workflow");
    const prompt = page.getByRole("textbox", {
      name: "Render prompt",
      exact: true,
    });
    const duration = page.getByLabel("Cut duration (seconds)", { exact: true });
    await add.click();
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await workflow.selectOption("wan-opening@1");

    await prompt.fill("Cyclist stops");
    await duration.fill("0.5");
    await add.click();
    await workflow.selectOption("wan-opening@1");
    await expect(
      page.getByRole("combobox", { name: "Transition", exact: true }),
    ).toHaveValue("cut");
    await page
      .getByRole("combobox", { name: "Transition", exact: true })
      .selectOption("continue");
    await expect(
      page.getByRole("combobox", { name: "Source shot", exact: true }),
    ).toHaveText(/Cyclist stops/);
    await prompt.fill("Cyclist dismounts");
    await duration.fill("0.5");
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await generateFilm(page);
    await openStandaloneTestRender(page);
    await expect(page.getByText(/Waiting for source take/)).toBeVisible();
    expect(generator.submissions).toHaveLength(1);
    expect(generator.submissions[0]["107"].inputs.length).toBe(1);
    generator.release();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const film = page.getByLabel("Film player");
    await expect(film).toBeVisible({ timeout: 60000 });
    await page
      .getByRole("button", { name: "Test render", exact: true })
      .click();
    await expect(page.getByText(/Source frame 7 of take/)).toBeVisible();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const download = await page
      .getByRole("link", { name: "Download film" })
      .getAttribute("href");
    const file = info.outputPath("film.mp4");
    await writeFile(
      file,
      await (
        await page.request.get(new URL(download ?? "", page.url()).href)
      ).body(),
    );
    const pixels = centerPixels(file);
    expect(pixels).toHaveLength(16 * 3);
    for (let frame = 0; frame < 16; frame++) {
      expect(pixels[3 * frame + (frame < 7 ? 0 : 1)]).toBeGreaterThan(200);
      expect(pixels[3 * frame + (frame < 7 ? 1 : 0)]).toBeLessThan(40);
    }
    expect(generator.submissions).toHaveLength(2);
    expect(generator.submissions[1]["113"]).toBeUndefined();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    const sourceTake = page.getByRole("combobox", {
      name: "Source take",
      exact: true,
    });
    await sourceTake.focus();
    const priorTake = sourceTake.getByRole("option", { name: /seed/ });
    await expect(priorTake).toHaveCount(1);
    const id = await priorTake.getAttribute("value");
    if (!id) throw Error("Missing source take ID");
    await sourceTake.selectOption(id);
    await page
      .getByRole("combobox", { name: "Source frame", exact: true })
      .selectOption("exact");
    await page.getByLabel("Source frame number (from 0)").fill("2");
    await page.getByRole("button", { name: /^1\. Cyclist stops/ }).click();
    await prompt.fill("Blue bell rings");
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await generateFilm(page);
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await expect(
      page.getByRole("link", { name: "Download film" }),
    ).not.toHaveAttribute("href", download ?? "", { timeout: 60000 });
    await page.reload();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    const ready = page.waitForEvent("download");
    await page.getByRole("link", { name: "Download film" }).click();
    await (await ready).saveAs(file);
    const pinnedPixels = centerPixels(file);
    expect(pinnedPixels).toHaveLength(48);
    for (let frame = 0; frame < 16; frame++)
      expect(pinnedPixels[frame * 3 + (frame < 8 ? 2 : 0)]).toBeGreaterThan(
        200,
      );
    await openStandaloneTestRender(page);
    await expect(
      page.getByText(`Source frame 2 of take ${id}`, { exact: true }),
    ).toBeVisible();
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});

test("a failed source holds its continuation and independent shots can finish", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("generator"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Missing frame");
    await page.getByLabel("Full H3 takes").uncheck();
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    for (const [index, prompt] of [
      "Damaged source",
      "Cyclist dismounts",
      "Independent station interior",
    ].entries()) {
      await page.getByRole("button", { name: "Add shot", exact: true }).click();
      if (index === 1) {
        await page.getByText("Advanced shot inputs", { exact: true }).click();
        await page.getByLabel("Planned workflow").selectOption("wan-opening@1");
        await page
          .getByRole("combobox", { name: "Transition", exact: true })
          .selectOption("continue");
        await page
          .getByRole("combobox", { name: "Source frame", exact: true })
          .selectOption("exact");
        await page.getByLabel("Source frame number (from 0)").fill("4");
      }
      await page
        .getByRole("textbox", { name: "Render prompt", exact: true })
        .fill(prompt);
    }
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await generateFilm(page);
    await openStandaloneTestRender(page);
    await expect(
      page.getByRole("button", { name: "Take 3 · ready" }),
    ).toBeVisible({ timeout: 60000 });
    await page.getByRole("button", { name: "Take 2 · blocked" }).click();
    await expect(
      page.getByRole("alert").filter({
        hasText: /Source take .* is failed. Frame 4 is unavailable/,
      }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await page.getByRole("button", { name: "Job details" }).click();
    const shots = page
      .getByRole("region", { name: "Film job" })
      .getByRole("listitem");
    await expect(shots.nth(0)).toHaveText(/Damaged source · Failed/);
    await expect(shots.nth(1)).toHaveText(
      /Cyclist dismounts · Blocked · Source take .* is failed. Frame 4 is unavailable/,
    );
    await expect(shots.nth(2)).toHaveText(
      /Independent station interior · Completed/,
    );
    const failed = shots.first();
    await failed.getByText("Prompt for shot 1").press("Enter");
    await expect(
      failed.getByText("Damaged source", { exact: true }),
    ).toBeVisible();
    await expect(shots.nth(1)).toContainText(
      /Frame 4 is unavailable.*Prompt for shot 2/,
    );
    expect(generator.submissions).toHaveLength(2);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
