import { expect, type Locator, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { openStandaloneTestRender, startStudio } from "./studio.ts";

const width = (element: Locator) =>
  element.evaluate((el) => el.getBoundingClientRect().width);

test("Resizable storyboard remembers widths per display without changing the film", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("studio"));
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Sunrise");
    await page.getByLabel("Full H3 takes").uncheck();
    await button("Create project").click();
    await button("Storyboard").click();
    await button("Add shot").click();
    const prompt = page.getByLabel("Render prompt", { exact: true });
    await prompt.fill("Sunrise in the mountains");
    await button("Save storyboard").click();
    const saved = page.getByLabel("Storyboard status");
    await expect(saved).toHaveText("Saved revision 1");
    const inspector = page.getByLabel("Storyboard inspector", { exact: true });
    const divider = page.getByRole("separator", {
      name: "Shot inspector width",
    });
    const rail = page.getByRole("separator", { name: "Shot list width" });
    await expect(divider).toBeVisible();
    const original = await width(inspector);
    await divider.press("ArrowLeft");
    await expect.poll(() => width(inspector)).toBeGreaterThan(original + 5);
    await expect(divider).toBeFocused();
    const preferred = await width(inspector);
    await page.reload();
    await expect.poll(() => width(inspector)).toBeCloseTo(preferred, 0);
    await expect(saved).toHaveText("Saved revision 1");
    await divider.press("Enter");
    await expect.poll(() => width(inspector)).toBeCloseTo(original, 0);
    await rail.press("End");
    await rail.press("Enter");
    await divider.press("End");
    await expect(page.getByLabel("Preview of shot 1")).toBeInViewport({
      ratio: 1,
    });
    await expect(saved).toHaveText("Saved revision 1");
    const maximum = await width(inspector);
    await prompt.fill("Sunrise at the lake");
    const box = await divider.boundingBox();
    if (!box) throw Error("Missing inspector divider");
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 130, y);
    await page.mouse.up();
    await expect(prompt).toBeFocused();
    await expect.poll(() => width(inspector)).toBeLessThan(maximum - 100);
    const dragged = await width(inspector);
    expect(dragged).toBeGreaterThan(original);
    const initial = page.viewportSize();
    if (!initial) throw Error("No viewport");
    await page.setViewportSize(
      initial.width > 2200
        ? { width: 1920, height: 900 }
        : { width: 2560, height: 1440 },
    );
    await expect.poll(() => width(inspector)).not.toBeCloseTo(dragged, 0);
    await page.setViewportSize(initial);
    await expect.poll(() => width(inspector)).toBeCloseTo(dragged, 0);
    await expect(prompt).toBeFocused();
    await divider.dblclick();
    await expect.poll(() => width(inspector)).toBeCloseTo(original, 0);
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveValue("Sunrise at the lake");
  } finally {
    await studio.stop();
  }
});

test("Pane limits keep actions available during setup, rendering and playback", async ({
  page,
}, info) => {
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const resize = async (name: string, control: Locator) => {
      const separator = page.getByRole("separator", { name: `${name} width` });
      await expect(separator).toBeVisible();
      await separator.press("Home");
      const low = await separator.boundingBox();
      if (!low) throw Error(`Missing ${name} separator`);
      await expect(control).toBeInViewport({ ratio: 0.999 });
      await separator.press("End");
      await expect
        .poll(async () =>
          Math.abs(((await separator.boundingBox())?.x ?? low.x) - low.x),
        )
        .toBeGreaterThan(10);
      await expect(control).toBeInViewport({ ratio: 0.999 });
      await separator.press("Enter");
    };
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Lakeside");
    await page.getByLabel("Full H3 takes").uncheck();
    await button("Create project").click();
    await button("Create").click();
    await resize(
      "Cast and settings",
      page.getByLabel("Scenario", { exact: true }),
    );
    await resize("Planning options", button("Plan shots"));
    await openStandaloneTestRender(page);
    await resize("Test settings", button("Render test take"));
    await button("Storyboard").click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await button("Add shot").click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Silent red light");
    await button("Save storyboard").click();
    await button("Render").click();
    const render = button("Render final now");
    await resize("Film summary", render);
    await resize("Workflow check", render);
    await render.click();
    await resize(
      "Shot queue",
      page.getByRole("heading", { name: "Shot queue" }),
    );
    generator.release();
    await button("Review & export").click();
    const player = page.getByLabel("Film player");
    await expect(player).toBeVisible({ timeout: 60000 });
    await page.getByRole("slider", { name: "Playhead" }).press("ArrowRight");
    const time = () =>
      player.evaluate((el: HTMLVideoElement) => el.currentTime);
    await expect.poll(time).toBeGreaterThan(0);
    const before = await time();
    await resize("Review tools", player);
    await expect.poll(time).toBeCloseTo(before);
    expect(generator.submissions).toHaveLength(1);
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});
