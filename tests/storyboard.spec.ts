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
    const inspector = page.getByRole("complementary", {
      name: "Storyboard inspector",
    });
    const title = inspector.getByRole("heading", { name: /^Shot \d/ });
    await expect(title).toHaveText("Shot 1 · Untitled shot");
    await page.getByLabel("Render prompt").fill("Cyclist at the gate");
    await expect(title).toHaveText("Shot 1 · Cyclist at the gate");
    await page.getByRole("button", { name: "Add shot" }).click();
    await page.getByLabel("Render prompt").fill("Courtyard lights");
    await page.getByRole("button", { name: "Move up" }).click();
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Action", { exact: true }).fill("Lights flicker");
    await expect(title).toHaveText("Shot 1 · Lights flicker");
    await page
      .getByRole("button", { name: /^2\. Cyclist at the gate/ })
      .click();
    await page.getByLabel("Include shot 1 in batch", { exact: true }).check();
    await expect(title).toHaveText("Shot 2 · Cyclist at the gate");
    await page.getByLabel("Include shot 2 in batch", { exact: true }).check();
    await page
      .getByRole("button", { name: "Lock selected shots", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: /2\. Cyclist at the gate.*locked/ }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Storyboard status" }),
    ).toHaveText(/Saved revision 1/);
    await page.reload();
    await expect(
      page.getByRole("button", { name: /1\. Lights flicker/ }),
    ).toBeVisible();
    await expect(page.getByLabel("Render prompt")).toBeDisabled();
    await page.getByRole("button", { name: "Unlock shot" }).click();
    await expect(page.getByLabel("Render prompt")).toBeEditable();
  } finally {
    await studio.stop();
  }
});
