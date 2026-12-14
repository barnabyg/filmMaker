import { test, expect } from "@playwright/test";
import { openStandaloneTestRender, startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";
test("a reference-free take plays the same retrieved video after restarting the studio", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const library = info.outputPath("library");
  let studio = await startStudio(library, generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Night exterior");
    await page.getByRole("button", { name: "Create project" }).click();
    await openStandaloneTestRender(page);
    await page.getByLabel("Shot prompt").fill("A red door in the rain");
    await page
      .getByLabel("Workflow", { exact: true })
      .selectOption({ label: "Wan 2.2 · Text to video" });
    await page.getByLabel("Seed", { exact: true }).fill("103");
    const id = new URL(page.url()).searchParams.get("project");
    const rejected = await page.request.post(
      `${studio.url}/api/projects/${id}/takes`,
      {
        data: {
          profile: "wan-text@1",
          seed: 103,
          prompt: "A red door",
          settings: { width: 768, height: 432, frames: 17, fps: 16 },
        },
      },
    );
    expect(rejected.status()).toBe(400);
    expect(await rejected.text()).toContain("native resolution preset");
    generator.faults.missingNode = "UNETLoader";
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("A red door in the rain");
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Planned workflow").selectOption("wan-text@1");
    await expect(
      page.getByRole("status", { name: "Workflow check" }),
    ).toContainText("ComfyUI node unavailable: UNETLoader");
    await openStandaloneTestRender(page);
    await page.getByRole("button", { name: "Render test take" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "ComfyUI node unavailable: UNETLoader",
    );
    expect(generator.submissions).toHaveLength(0);
    await expect(page.getByRole("button", { name: /Take \d+ ·/ })).toHaveCount(
      0,
    );
    generator.faults.missingNode = "";
    await page.getByRole("button", { name: "Render test take" }).click();
    const player = page.getByLabel("Take player");
    await expect(player).toBeVisible();
    await expect
      .poll(() => player.evaluate((el: HTMLVideoElement) => el.videoWidth))
      .toBe(160);
    await player.evaluate(async (el: HTMLVideoElement) => {
      el.muted = true;
      await el.play();
    });
    await expect
      .poll(() => player.evaluate((el: HTMLVideoElement) => el.currentTime))
      .toBeGreaterThan(0);
    expect(generator.submissions).toHaveLength(1);
    expect(generator.submissions[0]["5"].inputs.text).toBe(
      "A red door in the rain",
    );
    expect(generator.submissions[0]["10"].inputs.noise_seed).toBe(103);
    const project = new URL(page.url()).search;
    await studio.stop();
    studio = await startStudio(library, generator.url);
    await page.goto(studio.url + project);
    await openStandaloneTestRender(page);
    await expect(
      page.getByText("A red door in the rain", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("103", { exact: true })).toBeVisible();
    await expect(page.getByText("wan-text@1", { exact: true })).toBeVisible();
    const src = await player.getAttribute("src");
    expect(src).toBeTruthy();
    expect(await (await page.request.get(studio.url + src)).body()).toEqual(
      generator.media,
    );
    expect(generator.submissions).toHaveLength(1);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("an undecodable generator output reports a media failure and cannot be played", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"), true);
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Corrupt output");
    await page.getByRole("button", { name: "Create project" }).click();
    await openStandaloneTestRender(page);
    await page
      .getByLabel("Workflow", { exact: true })
      .selectOption("wan-text@1");
    await page.getByLabel("Shot prompt").fill("A red signal");
    await page.getByRole("button", { name: "Render test take" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "Could not decode the generated MP4",
    );
    await expect(page.getByLabel("Take player")).toHaveCount(0);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("an empty storyboard keeps standalone footage in the take monitor", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Empty platform");
    await page.getByRole("button", { name: "Create project" }).click();
    await openStandaloneTestRender(page);
    await page
      .getByLabel("Workflow", { exact: true })
      .selectOption("wan-text@1");
    await page.getByLabel("Shot prompt").fill("A train passes");
    await page.getByRole("button", { name: "Render test take" }).click();
    await expect(
      page
        .getByRole("region", { name: "Take monitor" })
        .getByLabel("Take player"),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Back to Storyboard" })
      .press("Enter");
    await expect(
      page.getByRole("button", { name: "Standalone test render" }),
    ).toBeFocused();
    await expect(page.getByLabel("Selected shot preview")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Add first shot" }),
    ).toBeVisible();
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
