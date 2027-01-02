import { expect, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { longPrompt } from "./long-prompt.ts";
import { generateFilm, restartInGenerate, startStudio } from "./studio.ts";

test("inspect submitted inputs, pause at first preview and cancel across restart", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("backend"));
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Bridge");
    await page.getByLabel("Full H3 takes").uncheck();
    await button("Create project").click();
    await button("Storyboard").click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await button("Add shot").click();
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Planned workflow").selectOption("wan-opening@1");
    await page.getByLabel("Render prompt", { exact: true }).fill(longPrompt);
    await page.getByLabel("Cut duration (seconds)", { exact: true }).fill("1");
    await button("Film images").click();
    await page
      .getByLabel("Import reference")
      .setInputFiles("examples/cyclist/approach.jpg");
    await button("approach.jpg").click();
    await button("Use as opening image").click();

    for (const prompt of ["Bridge opens", "Rain falls"]) {
      await button("Add shot").click();
      await page.getByLabel("Render prompt", { exact: true }).fill(prompt);
      await page
        .getByLabel("Cut duration (seconds)", { exact: true })
        .fill("1");
    }
    await button("Save storyboard").click();
    generator.faults.holdFirst = true;
    generator.faults.holdSecond = true;
    await generateFilm(page);
    const monitor = page.getByRole("region", { name: "Rendering monitor" });
    const view = button("View prompt for shot 1");
    await expect(view).toBeVisible({ timeout: 30000 });
    const job = page.getByRole("region", { name: "Film job" });
    for (const control of [
      view,
      button("Job details"),
      button("Pause after active shot"),
      button("Cancel remaining shots"),
      monitor.getByRole("heading", { name: "Shot queue" }),
      monitor.getByText(/Last backend update/),
      monitor.getByRole("img", { name: "Opening image · approach.jpg" }),
    ]) {
      await expect(control).toBeInViewport({ ratio: 0.999 });
    }
    await expect(monitor.getByText(longPrompt, { exact: true })).toBeVisible();
    await expect(monitor.getByRole("img")).toHaveJSProperty("complete", true);
    expect(
      await monitor
        .getByRole("img")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    ).toBeGreaterThan(0);
    await expect(
      monitor.getByText(/Last backend update · [0-9]+ s ago/),
    ).toBeVisible({ timeout: 30000 });
    await page.screenshot({ path: info.outputPath("waiting.png") });
    await expect(page.getByText(/shots complete/)).toHaveCount(1);
    await expect(job.getByText("0%", { exact: true })).toBeVisible();
    await view.press("Enter");
    await expect(
      page.getByText("Prompt for shot 1", { exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(view).toBeFocused();
    await button("Storyboard").press("Enter");
    await expect(button("Render")).toHaveAccessibleDescription(
      "Rendering 1 of 3",
    );
    await button("Render").press("Enter");
    await button("Pause after active shot").press("Enter");
    await expect(job).toContainText("Pausing after the active shot");
    generator.releaseFirst();
    await expect(button("Resume film")).toBeInViewport({
      ratio: 0.999,
      timeout: 30000,
    });
    const preview = monitor.getByLabel("Rendered shot 1");
    await expect(preview).toBeInViewport({ ratio: 0.999 });
    await expect(job.getByText("33%", { exact: true })).toBeVisible();
    await button("Resume film").press("Enter");
    await expect(monitor.getByText(/Step 3 of 8/)).toBeVisible({
      timeout: 30000,
    });
    page.once("dialog", (dialog) => dialog.accept());
    await button("Cancel remaining shots").press("Enter");
    await expect(job).toContainText("Cancelling after the active shot");
    studio = await restartInGenerate(
      page,
      studio,
      library,
      generator.url,
      new URL(page.url()).search,
    );
    await expect(job).toContainText("Cancelling after the active shot");
    generator.release();
    await expect(job).toContainText("Film cancelled", { timeout: 30000 });
    await monitor
      .getByRole("button", { name: /^1\. subject_definitions/ })
      .press("Enter");
    await preview.evaluate((video: HTMLVideoElement) => video.play());
    await expect
      .poll(() =>
        preview.evaluate((video: HTMLVideoElement) => video.currentTime),
      )
      .toBeGreaterThan(0);
    expect(generator.submissions).toHaveLength(2);
  } finally {
    generator.releaseFirst();
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});
