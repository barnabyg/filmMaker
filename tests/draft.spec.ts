import { expect, test as base, type Page } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

const test = base.extend({
  page: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("backend"));
    try {
      const studio = await startStudio(
        info.outputPath("library"),
        generator.url,
      );
      try {
        await page.goto(studio.url);
        await use(page);
      } finally {
        await studio.stop();
      }
    } finally {
      await generator.stop();
    }
  },
});

async function createProject(page: Page, name: string) {
  await page.getByLabel("Project name").fill(name);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 0",
  );
}

test("restoring a draft recovers shot order, prompts, brief and inherited settings before an explicit save", async ({
  page,
}) => {
  await createProject(page, "Station");
  for (const prompt of ["Platform", "Ticket office"]) {
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    await page.getByLabel("Render prompt", { exact: true }).fill(prompt);
  }
  await page.getByRole("button", { name: "Save storyboard" }).click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.getByText("Film brief", { exact: true }).click();
  await page.getByLabel("Scenario").fill("Last train of the night");
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await page.getByLabel("Scene name").fill("Platform");
  await page.getByLabel("Edit settings for").selectOption("project");
  await page.getByLabel("Project workflow").selectOption("wan-opening@1");
  await page.getByLabel("Edit settings for").selectOption("scene");
  await page.getByLabel("Scene workflow").selectOption("wan-text@1");
  await page.getByRole("button", { name: "Move up" }).click();
  await page
    .getByLabel("Render prompt", { exact: true })
    .fill("Dark ticket office");
  await page.reload();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await expect(
    page.getByRole("button", { name: /^1\. Platform/ }),
  ).toBeVisible();
  const restore = page.getByRole("button", { name: "Restore draft" });
  await expect(restore).toBeVisible();
  await restore.click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Unsaved changes",
  );
  await expect(
    page.getByRole("button", { name: /^1\. Dark ticket office/ }),
  ).toBeVisible();
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    "Dark ticket office",
  );
  await page.getByText("Film brief", { exact: true }).click();
  await expect(page.getByLabel("Scenario")).toHaveValue(
    "Last train of the night",
  );
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await page.getByLabel("Edit settings for").selectOption("project");
  await expect(page.getByLabel("Project workflow")).toHaveValue(
    "wan-opening@1",
  );
  await page.getByLabel("Edit settings for").selectOption("scene");
  await expect(page.getByLabel("Scene workflow")).toHaveValue("wan-text@1");
  await page.getByRole("button", { name: "Save storyboard" }).click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 2",
  );
  await page.reload();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 2",
  );
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    "Dark ticket office",
  );
  await expect(restore).toHaveCount(0);
});

test("a rejected save stays recoverable in its project until explicitly discarded", async ({
  page,
}) => {
  await createProject(page, "Late train");
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill("Engine departs");
  await page.getByRole("button", { name: "Save storyboard" }).click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await prompt.fill("Empty platform");
  await page.getByLabel("Cut duration (seconds)", { exact: true }).fill("99");
  await page.getByRole("button", { name: "Save storyboard" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /^Error: Shot 1.*Duration/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: "filmMaker" }).click();
  await createProject(page, "Morning train");
  await expect(page.getByRole("button", { name: "Restore draft" })).toHaveCount(
    0,
  );
  await page.getByRole("link", { name: "filmMaker" }).click();
  await page.getByRole("link", { name: "Late train" }).click();
  await page.getByRole("button", { name: "Restore draft" }).click();
  await expect(prompt).toHaveValue("Empty platform");
  await expect(
    page.getByLabel("Cut duration (seconds)", { exact: true }),
  ).toHaveValue("99");
  await page.reload();
  const discard = page.getByRole("button", { name: "Discard draft" });
  await expect(discard).toBeVisible();
  await discard.click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await expect(prompt).toHaveValue("Engine departs");
  await page.reload();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await expect(discard).toHaveCount(0);
  await expect(prompt).toBeEditable();
});

test("running out of local storage warns the editor and saving clears the earlier draft", async ({
  page,
}) => {
  await createProject(page, "Dawn");
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill("Early light");
  // Simulate the browser refusing further writes after a draft already exists.
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Storage full", "QuotaExceededError");
    };
  });
  await prompt.fill("Sun rises");
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /Local draft recovery is unavailable/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Save storyboard" }).click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.reload();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await expect(page.getByRole("button", { name: "Discard draft" })).toHaveCount(
    0,
  );
  await expect(prompt).toHaveValue("Sun rises");
});
