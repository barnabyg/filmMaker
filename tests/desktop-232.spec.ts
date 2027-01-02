import { expect, test } from "@playwright/test";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";

test("keyboard and playhead marks stay visible and submit just the chosen takes", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const generator = await startGenerator(info.outputPath("backend"));
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const { id } = await (
      await page.request.post(`${studio.url}/api/projects`, {
        data: { name: "Stations" },
      })
    ).json();
    const saved = await page.request.post(
      `${studio.url}/api/projects/${id}/storyboard`,
      {
        data: {
          ...blankStoryboard(),
          shots: Array.from({ length: 20 }, (_, i) => ({
            ...blankShot(),
            profile: "wan-text@1",
            prompt: `Station ${i + 1}`,
          })),
        },
      },
    );
    expect(saved.ok()).toBeTruthy();
    await page.goto(`${studio.url}?project=${id}`);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await generateFilm(page);
    await button("Review cut").click({ timeout: 180000 });
    const tab = page.getByRole("tab", { name: "Retakes" });
    await tab.press("Enter");
    const last = page.getByLabel("Retake shot 20", { exact: true });
    const clip = button("Go to 20. Station 20");
    await clip.press("Enter");
    await expect(button("Render 0 marked shots")).toBeDisabled();
    const select = button("Select shot at playhead");
    await select.press("Enter");
    await expect(select).toBeFocused();
    await expect(last).toBeChecked();
    await expect(last).toBeInViewport({ ratio: 0.999 });
    await expect(clip).toHaveAccessibleDescription("Marked for retake");
    await expect(page.getByLabel("Shot 20 frame")).toBeInViewport({
      ratio: 0.999,
    });
    await select.press("Tab");
    for (let i = 1; i < 20; i++) await page.keyboard.press("Tab");
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport({ ratio: 0.999 });
    await page.keyboard.press("Space");
    await expect(button("Render 0 marked shots")).toBeDisabled();
    await expect(clip).not.toHaveAccessibleDescription("Marked for retake");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Space");
    await expect(button("Go to 19. Station 19")).toHaveAccessibleDescription(
      "Marked for retake",
    );
    await tab.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    const render = button("Render 1 marked shot");
    for (const control of [
      select,
      page.getByLabel("Retake seed"),
      page.getByLabel("After batch succeeds"),
      render,
    ])
      await expect(control).toBeInViewport({ ratio: 0.999 });
    await render.press("Enter");
    await expect(page.getByText("Retakes ready to compare")).toBeVisible({
      timeout: 60000,
    });
    expect(generator.submissions).toHaveLength(21);
    expect(generator.submissions[20]["5"].inputs.text).toBe("Station 19");
    await page.getByLabel("Review shot").selectOption({ index: 18 });
    await expect(
      page.getByLabel("Review take").getByRole("option"),
    ).toHaveCount(2);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
