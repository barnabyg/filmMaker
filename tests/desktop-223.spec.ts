import { expect, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";

test("planned timeline keeps the active frame in view without taking focus from the editor", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Night train");
    await page.getByLabel("Full H3 takes").uncheck();
    await button("Create project").click();
    await button("Storyboard").click();
    const prompt = page.getByLabel("Render prompt", { exact: true });
    for (let i = 1; i <= 20; i++) {
      await button("Add shot").click();
      await prompt.fill(`Platform ${i}`);
    }
    const line = page.getByRole("region", { name: "Planned timeline" });
    const last = button("Go to 20. Platform 20");
    const head = line.getByRole("slider", { name: "Playhead" });
    await expect(line).toBeInViewport({ ratio: 1 });
    expect((await line.boundingBox())?.width).toBeGreaterThan(
      (page.viewportSize()?.width ?? 1920) * 0.9,
    );
    await last.press("Enter");
    await expect(last).toBeFocused();
    await head.press("ArrowLeft");
    await expect(prompt).toHaveValue("Platform 19");
    await expect(head).toBeFocused();
    await head.press("End");
    await expect(prompt).toHaveValue("Platform 20");
    await button("Zoom in").press("Enter");
    await expect(last).toBeInViewport({ ratio: 0.99 });
    await prompt.focus();
    await page.setViewportSize({ width: 2080, height: 998 });
    await expect(prompt).toBeFocused();
    await expect(last).toBeInViewport({ ratio: 0.99 });
    await button("Fit sequence").press("Enter");
    await expect(button("Go to 1. Platform 1")).toBeInViewport({ ratio: 0.99 });
    await expect(last).toBeInViewport({ ratio: 0.99 });
  } finally {
    await studio.stop();
  }
});

test("cut playhead seeks to trimmed shot boundaries, retaining selected takes", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  generator.faults.holdHistory = 1;
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Silent red lights");
    await page.getByLabel("Full H3 takes").uncheck();
    await button("Create project").click();
    await button("Storyboard").click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    for (const text of ["Silent red light", "Blue bell rings"]) {
      await button("Add shot").click();
      await page.getByLabel("Render prompt", { exact: true }).fill(text);
    }
    await button("Save storyboard").click();
    await button("Go to 1. Silent red light").press("Enter");
    await generateFilm(page);
    await button("Storyboard").click();
    const planned = page.getByRole("region", { name: "Planned timeline" });
    const cursor = planned.getByRole("slider", { name: "Playhead" });
    await expect(cursor).toHaveValue("0");
    generator.release();
    const preview = page.getByLabel("Selected shot preview");
    await expect(preview).toBeVisible({ timeout: 60000 });
    await preview.evaluate((video: HTMLVideoElement) => {
      video.currentTime = 0.5;
    });
    await expect(cursor).toHaveValue("8");
    const second = button("Go to 2. Blue bell rings");
    await second.press("Enter");
    const boundary = () =>
      second.evaluate((el) => el.getBoundingClientRect().x);
    const centre = await boundary();
    await button("Zoom in").press("Enter");
    await expect
      .poll(async () => Math.abs((await boundary()) - centre))
      .toBeLessThan(1);
    await cursor.press("ArrowRight");
    await expect(cursor).toHaveValue("17");
    await expect
      .poll(async () => Math.abs((await boundary()) - centre))
      .toBeLessThan(1);
    await button("Review & export").click();
    const player = page.getByLabel("Film player");
    await expect(player).toBeVisible({ timeout: 60000 });
    const previous = await player.getAttribute("src");
    const compare = page.getByRole("tab", { name: "Compare & trim" });
    await compare.click();
    const candidate = page.getByRole("combobox", { name: "Review take" });
    await expect(candidate).toBeVisible();
    const take = await candidate.inputValue();
    await page.getByLabel("Trim start (frames)").fill("2");
    await button("Apply trims").click();
    await expect(player).not.toHaveAttribute("src", previous ?? "", {
      timeout: 60000,
    });
    await compare.click();
    const line = page.getByRole("region", { name: "Cut timeline" });
    await expect(line).toBeInViewport({ ratio: 1 });
    const head = line.getByRole("slider", { name: "Playhead" });
    await button("Go to 2. Blue bell rings").press("Enter");
    await expect(head).toHaveValue("14");
    await button("Zoom in").click();
    await head.press("ArrowLeft");
    await expect(head).toBeFocused();
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeCloseTo(13 / 16);
    await expect(candidate).toHaveValue(take);
    await expect(button("Go to 1. Silent red light")).toHaveAttribute(
      "aria-current",
      "true",
    );
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});
