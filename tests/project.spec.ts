import { test, expect } from "@playwright/test";
import { openStandaloneTestRender, startStudio } from "./studio.ts";
test("a filmmaker can create a project and return to it", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Signal box");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(
      page.getByRole("heading", { name: "Signal box" }),
    ).toBeVisible();
    await page.goto(studio.url);
    await page.getByRole("link", { name: "Signal box" }).click();
    await openStandaloneTestRender(page);
    await expect(page.getByLabel("Shot prompt")).toBeVisible();
  } finally {
    await studio.stop();
  }
});
