import { expect, test as base, type Page } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

const test = base.extend<{ project: Page }>({
  project: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("generator"));
    try {
      const studio = await startStudio(
        info.outputPath("library"),
        generator.url,
      );
      try {
        await page.goto(studio.url);
        await page.getByLabel("Project name").fill("Night train");
        await page.getByRole("button", { name: "Create project" }).click();
        await expect(
          page.getByRole("status", { name: "Storyboard status" }),
        ).toContainText("Saved revision 0");
        await use(page);
      } finally {
        await studio.stop();
      }
    } finally {
      await generator.stop();
    }
  },
});

test("opening the brief focuses Scenario and waits for an explicit plan request", async ({
  project: page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/storyboard/plan"))
      requests.push(request.url());
  });
  const scenario = page.getByRole("textbox", { name: "Scenario" });
  await expect(scenario).toBeHidden();
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await expect(scenario).toBeFocused();
  await expect(scenario).toBeInViewport({ ratio: 1 });
  await page.keyboard.type("A passenger boards the night train.");
  await expect(page.getByRole("button", { name: "Plan shots" })).toBeEnabled();
  expect(requests).toHaveLength(0);
});

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport });
    test("start a storyboard and type into each new shot", async ({
      project: page,
    }) => {
      const first = page.getByRole("button", { name: "Add first shot" });
      await expect(first).toBeInViewport({ ratio: 1 });
      await expect(
        page.getByRole("button", { name: "Plan from a brief" }),
      ).toBeInViewport({ ratio: 1 });
      await first.focus();
      await page.keyboard.press("Enter");
      const prompt = page.getByRole("textbox", {
        name: "Render prompt",
        exact: true,
      });
      await expect(prompt).toBeFocused();
      await expect(prompt).toBeInViewport({ ratio: 1 });
      await page.keyboard.type("Train at dusk");
      await expect(
        page.getByRole("button", { name: /^1\. Train at dusk/, pressed: true }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: /^2\./ })).toHaveCount(0);
      await page.getByRole("button", { name: "Add shot", exact: true }).click();
      await expect(prompt).toBeFocused();
      await expect(prompt).toBeInViewport({ ratio: 1 });
      await page.keyboard.type("Train at dawn");
      await expect(
        page.getByRole("button", { name: /^2\. Train at dawn/, pressed: true }),
      ).toBeVisible();
    });
  });
}
