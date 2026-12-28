import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

for (const viewport of [
  { width: 1366, height: 768 },
  { width: 390, height: 844 },
]) {
  test(`References returns to the same task at ${viewport.width}`, async ({
    page,
  }, info) => {
    const studio = await startStudio(info.outputPath("project"));
    try {
      await page.setViewportSize(viewport);
      await page.goto(studio.url);
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await page.getByLabel("Project name").fill("Workshop");
      await button("Create project").click();
      const scenario = page.getByLabel("Scenario");
      const trigger = button("References");
      for (const stage of [
        "Create",
        "Render",
        "Review & export",
        "Storyboard",
      ]) {
        await button(stage).click();
        if (stage === "Create")
          await scenario.fill("Sarah enters the workshop.");
        await expect(trigger).toBeEnabled();
        await trigger.press("Enter");
        const library = page.getByRole("dialog", {
          name: "Reference library",
        });
        await expect(library.getByLabel("Import reference")).toBeInViewport();
        await expect(button("Close library")).toBeFocused();
        if (stage === "Review & export") {
          await library.getByLabel("Import reference").drop({
            files: [
              "examples/cyclist/rider.jpg",
              "examples/cyclist/approach.jpg",
            ],
          });
          await expect(button("rider.jpg")).toBeVisible();
          await expect(button("approach.jpg")).toBeVisible();
        }
        await page.keyboard.press("Escape");
        await expect(trigger).toBeFocused();
        await expect(button(stage)).toHaveAttribute("aria-current", "step");
      }
      await button("Add first shot").click();
      await button("Add shot").click();
      const prompt = page.getByLabel("Render prompt", { exact: true });
      await prompt.fill("Sarah opens the green door.");
      const local = button("Open library");
      await local.focus();
      const before = await local.boundingBox();
      await local.press("Enter");
      await button("rider.jpg").click();
      await page.getByLabel("Persistent details").fill("Yellow coat");
      await button("Close library").click();
      await expect(local).toBeFocused();
      expect(await local.boundingBox()).toEqual(before);
      await expect(prompt).toHaveValue("Sarah opens the green door.");
      await button("Create").click();
      await expect(scenario).toHaveValue("Sarah enters the workshop.");
    } finally {
      await studio.stop();
    }
  });
}

test("retry one failed photo and reopen an images-only project", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("project"));
  try {
    await page.goto(studio.url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Project name").fill("Workshop");
    await button("Create project").click();
    await button("Create").click();
    await button("References").click();
    await page.route(
      "**/images?name=rider.jpg",
      (r) => r.fulfill({ status: 503, json: { error: "Busy" } }),
      { times: 1 },
    );
    const picker = page.getByLabel("Import reference");
    const chooser = page.waitForEvent("filechooser");
    await picker.press("Enter");
    await (await chooser).setFiles([
      {
        name: "rider.jpg",
        mimeType: "image/jpeg",
        buffer: await readFile("examples/cyclist/rider.jpg"),
      },
      {
        name: "station.png",
        mimeType: "image/png",
        buffer: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPSkAAAAASUVORK5CYII=",
          "base64",
        ),
      },
    ]);
    await expect(button("station.png")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText("Busy");
    await button("Retry rider.jpg").click();
    await expect(button("rider.jpg")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await button("station.png").click();
    await page.getByLabel("Reference name").fill("Workshop");
    await page.getByLabel("Reference category").selectOption("Location");
    await page.getByLabel("Persistent details").fill("Green door");
    await page.getByLabel("Scene for changes").fill("Dawn");
    await page.getByLabel("Changes in Dawn").fill("Door ajar");
    await button("Close library").click();
    await page.getByLabel("Plan with rider.jpg").uncheck();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await page.reload();
    await button("References").click();
    await expect(button("rider.jpg")).toHaveCount(1);
    await expect(button("rider.jpg")).toContainText(
      "Not selected for planning",
    );
    await expect(button("Workshop")).toContainText("Selected for planning");
    await expect(button("Workshop")).toContainText("Unused");
    await button("Workshop").click();
    await expect(page.getByLabel("Reference category")).toHaveValue("Location");
    await expect(page.getByLabel("Persistent details")).toHaveValue(
      "Green door",
    );
    await expect(page.getByLabel("Changes in Dawn")).toHaveValue("Door ajar");
    await expect(page.getByText("No assigned shots")).toBeVisible();
  } finally {
    await studio.stop();
  }
});
