import { generateFilm } from "./studio.ts";
import { expect } from "@playwright/test";
import { shot, test } from "./plan-fixture.ts";

test("Planned action and adjacent shots follow the editor without footage", async ({
  page,
  propose,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  for (const label of ["Add first shot", "Plan from a brief"])
    await expect(button(label)).toBeInViewport({ ratio: 0.999 });
  await propose(
    ["Arrive", "Check the clock", "Board the train"].map((action) =>
      shot(action, "wan-text@1"),
    ),
  );
  await button("Use this plan").press("Enter");
  const canvas = page.getByRole("region", { name: /^Preview of shot / });
  await expect(canvas).toContainText("Start of film");
  await expect(canvas).toContainText("2. Check the clock");
  await button("Go to 2. Check the clock").press("Enter");
  for (const text of [
    "Planned action",
    "1. Arrive",
    "Check the clock",
    "3. Board the train",
    "No take yet",
  ])
    await expect(canvas.getByText(text, { exact: true })).toBeInViewport({
      ratio: 0.999,
    });
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.clear();
  await expect(canvas).toContainText("Missing render prompt");
  await expect(prompt).toBeFocused();
  await prompt.fill("She checks the time.");
  await expect(canvas).not.toContainText("Missing render prompt");
  await button("Go to 3. Board the train").press("Enter");
  await expect(canvas).toContainText("End of film");
  await expect(canvas).toContainText("2. Check the clock");
});
test("Retry unavailable previews and compare a take at the same frame by keyboard", async ({
  page,
  propose,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await propose([shot("Ride home")]);
  await button("Use this plan").press("Enter");
  await expect(button("Film images")).toBeEnabled();
  await button("Film images").press("Enter");
  let failedUrl = "";
  await page.route("**/images/*", (route) => {
    const request = route.request();
    if (request.resourceType() === "image") {
      failedUrl ||= request.url();
      if (request.url() === failedUrl) return route.fulfill({ status: 404 });
    }
    return route.continue();
  });
  await page
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/rider.jpg");
  await expect(button("Use as opening image")).toBeEnabled();
  await button("Use as opening image").press("Enter");
  await button("Save storyboard").press("Enter");
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    /Saved revision/,
  );
  const canvas = page.getByLabel("Preview of shot 1");
  const image = canvas.getByRole("img", { name: "rider.jpg" });
  await expect(canvas.getByText("Reference unavailable")).toBeVisible();
  const original = new URL(failedUrl);
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.ok() &&
        response.url() !== failedUrl &&
        new URL(response.url()).pathname === original.pathname,
      { timeout: 15000 },
    ),
    button("Retry reference").press("Enter"),
  ]);
  await expect(image).toBeInViewport({ ratio: 0.999 });
  await page.unroute("**/images/*");
  await page.route("**/api/takes/*/media", (route) =>
    route.fulfill({ status: 404 }),
  );
  await generateFilm(page);
  await button("Storyboard").press("Enter");
  await expect(canvas.getByText("Media unavailable")).toBeVisible({
    timeout: 30000,
  });
  await page.unroute("**/api/takes/*/media");
  await expect(button("Retry take")).toBeVisible();
  await button("Retry take").press("Enter");
  await expect(canvas.getByText("Media unavailable")).toBeHidden();
  const player = canvas.getByLabel("Selected shot preview");
  await expect(player).toBeInViewport({ ratio: 0.999 });
  await player.evaluate(async (v: HTMLVideoElement) => {
    await v.play();
  });
  await expect
    .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0);
  await expect(button("View reference")).toBeVisible();
  await button("View reference").press("Enter");
  await expect(image).toBeInViewport({ ratio: 0.999 });
  const time = await player.evaluate((v: HTMLVideoElement) => v.currentTime);
  await expect(player).toHaveJSProperty("paused", true);

  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await button("Play selected shot").press("Enter");
  await expect(player).toBeInViewport({ ratio: 0.999 });
  await expect(player).toHaveJSProperty("currentTime", time);
  await expect(
    page.getByRole("button", { name: /^1\. Ride home/, pressed: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    /Saved revision/,
  );
});
