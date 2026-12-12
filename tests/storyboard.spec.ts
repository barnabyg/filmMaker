import { test, expect } from "@playwright/test";
import { startStudio } from "./studio.ts";

test("a filmmaker can save a manual storyboard and revise its order after reopening", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Night shift");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("heading", { name: "Storyboard" })).toBeVisible(
      { timeout: 3000 },
    );
    await page.getByRole("button", { name: "Add shot" }).click();
    await page.getByLabel("Render prompt").fill("Cyclist at the gate");
    await page.getByRole("button", { name: "Add shot" }).click();
    await page.getByLabel("Render prompt").fill("Courtyard lights");
    await page.getByRole("button", { name: "Move up" }).click();
    await page.getByLabel("Select storyboard shot 1", { exact: true }).check();
    await page.getByLabel("Select storyboard shot 2", { exact: true }).check();
    await page
      .getByRole("button", { name: "Lock selected shots", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: /2\. Cyclist at the gate.*locked/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Save storyboard" }).click();
    await expect(
      page.getByRole("status", { name: "Storyboard status" }),
    ).toHaveText(/Saved revision 1/);
    await page.reload();
    await expect(
      page.getByRole("button", { name: /1\. Courtyard lights/ }),
    ).toBeVisible();
    await expect(page.getByLabel("Render prompt")).toBeDisabled();
    await page.getByRole("button", { name: "Unlock shot" }).click();
    await expect(page.getByLabel("Render prompt")).toBeEditable();
  } finally {
    await studio.stop();
  }
});
