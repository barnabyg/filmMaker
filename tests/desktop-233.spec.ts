import { expect, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";
import { wanClip } from "./footage.ts";

test("compare unequal takes at a shared cut frame and preview edits before applying", async ({
  page,
}, info) => {
  test.setTimeout(360000);
  const generator = await startGenerator(info.outputPath("backend"));
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    generator.outputOverrides.set(
      2,
      await wanClip(info.outputPath("long.mp4"), "512x288", 64),
    );
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Counting");
    await page.getByLabel("Full H3 takes").uncheck();
    await button("Create project").click();
    await button("Storyboard").click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    for (const text of ["Clock", "Train"]) {
      await button("Add shot").click();
      await page.getByLabel("Render prompt", { exact: true }).fill(text);
    }
    await button("Save storyboard").click();
    await generateFilm(page);
    await button("Review & export").click();
    const film = page.getByLabel("Film player");
    await expect(film).toBeVisible({ timeout: 60000 });
    const compare = page.getByRole("tab", { name: "Compare & trim" });
    await compare.press("Enter");
    const preview = page.getByLabel("Take comparison player");
    await page.getByLabel("Review shot").selectOption({ index: 1 });
    const head = page.getByRole("slider", { name: "Playhead" });
    await expect(head).toHaveValue("16");
    await button("Next frame").press("Enter");
    await expect(head).toHaveValue("17");
    await expect
      .poll(() => preview.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeCloseTo(1 / 16, 3);

    for (const action of [
      "Next frame",
      "Previous frame",
      "Loop join",
      "Apply trims",
      "Use this take",
      "Apply source offset",
    ])
      await expect(button(action)).toBeInViewport({ ratio: 1 });
    const a = await film.boundingBox(),
      b = await preview.boundingBox();
    if (!a || !b) throw Error("Missing monitors");
    expect(Math.abs(a.height - b.height)).toBeLessThan(1);
    expect(Math.abs(a.width - b.width)).toBeLessThan(1);
    expect(Math.abs(a.y - b.y)).toBeLessThan(1);
    await head.press("Home");
    await expect(
      page.getByText("Candidate unavailable at this frame"),
    ).toBeVisible();
    await button("Next frame").press("Enter");
    await expect(head).toHaveValue("16");
    const offset = page.getByLabel("Source offset (frames)");
    await offset.fill("5");
    const trim = page.getByRole("slider", { name: "Start trim handle" });
    await trim.press("ArrowRight");
    await expect(trim).toBeFocused();
    await expect(page.getByLabel("Trim start (frames)")).toHaveValue("1");
    await expect
      .poll(() => preview.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeCloseTo(6 / 16, 3);
    await button("Cancel preview").press("Enter");
    await expect(offset).toHaveValue("0");
    await expect(trim).toHaveValue("0");
    await expect(film).toHaveAttribute("src", "/api/films/1/media");

    await page.getByRole("tab", { name: "Retakes" }).click();
    await page.getByLabel("Retake shot 2").check();
    await button("Render 1 marked shot").click();
    await expect(page.getByText("Retakes ready to compare")).toBeVisible({
      timeout: 60000,
    });
    const shot = page.getByLabel("Review shot");
    await shot.selectOption({ index: 1 });
    const take = page.getByLabel("Review take");
    await button("Next frame").click();
    await take.selectOption({ index: 1 });
    await expect(button("Use this take")).toBeEnabled();
    await expect
      .poll(() => preview.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeCloseTo(1 / 16, 3);
    await expect(head).toHaveValue("17");
    const tail = page.getByLabel("Trim end (frames)");
    await tail.fill("4");
    await head.press("End");
    await expect(head).toHaveValue("31");
    await take.selectOption({ index: 0 });
    await expect
      .poll(() =>
        preview.evaluate(
          (video: HTMLVideoElement) =>
            video.readyState >= 2 && !video.seeking && video.duration === 4,
        ),
      )
      .toBe(true);
    await expect(
      page.getByText("Candidate unavailable at this frame"),
    ).toBeVisible();
    await expect(head).toHaveValue("31");
    await tail.fill("0");
    await expect
      .poll(() =>
        preview.evaluate((video: HTMLVideoElement) => video.currentTime),
      )
      .toBeCloseTo(15 / 16, 3);
    await preview.evaluate((video: HTMLVideoElement) => {
      video.currentTime = 0.5;
    });
    await expect(head).toHaveValue("24");
    const apply = async (action: string) => {
      const previous = await film.getAttribute("src");
      await button(action).click();
      await expect(film).not.toHaveAttribute("src", String(previous), {
        timeout: 60000,
      });
      await compare.click();
      await shot.selectOption({ index: 1 });
    };
    await offset.fill("5");
    await apply("Apply source offset");
    await trim.press("ArrowRight");
    await page.getByLabel("Trim end (frames)").fill("2");
    await apply("Apply trims");
    await page.reload();
    await button("Review & export").click();
    await compare.click();
    await shot.selectOption({ index: 1 });
    await expect(trim).toHaveValue("1");
    await expect(offset).toHaveValue("5");
    await expect(head).toHaveAttribute("max", "28");
    await head.press("End");
    await expect
      .poll(() => preview.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeCloseTo(18 / 16, 3);
    await page.getByRole("tab", { name: "Export" }).click();
    await page.getByText("Earlier cuts", { exact: true }).click();
    await page
      .getByLabel("Compare with")
      .selectOption({ label: "Final cut 1 · Revision 1" });
    await expect(page.getByLabel("Earlier cut player")).toHaveAttribute(
      "src",
      "/api/films/1/media",
    );
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
