import { expect, test } from "@playwright/test";
import { openStandaloneTestRender, startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";

test("Test a setting, retry and edit beside the previous take", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Workshop");
    await page.getByRole("button", { name: "Create project" }).click();
    await openStandaloneTestRender(page);
    const settings = page.getByRole("form", { name: "Test take settings" });
    const workflow = settings.getByLabel("Workflow", { exact: true });
    const prompt = settings.getByLabel("Shot prompt");
    const render = settings.getByRole("button", { name: "Render test take" });
    const monitor = page.getByRole("region", { name: "Take monitor" });
    const fixed = async () => {
      for (const control of [workflow, prompt, render, monitor])
        await expect(control).toBeInViewport({ ratio: 1 });
    };
    await expect(render).toBeDisabled();
    await fixed();
    await expect(settings.getByRole("status")).toBeInViewport({ ratio: 1 });
    await workflow.focus();
    await page.keyboard.press("Tab");
    await expect(prompt).toBeFocused();
    await prompt.fill("Pan across <Picture 1>.");
    await settings
      .getByLabel("Import setting image")
      .setInputFiles("examples/cyclist/approach.jpg");
    const preview = monitor.getByRole("img", { name: /Setting/ });
    await expect(preview).toBeInViewport({ ratio: 1 });
    await settings.getByLabel("Seed", { exact: true }).fill("872");
    await page.keyboard.press("Tab");
    const length = settings.getByLabel("Generated length");
    await expect(length).toBeFocused();
    await expect(length).toBeInViewport({ ratio: 1 });
    await fixed();
    await length.selectOption("15");
    await page.keyboard.press("Tab");
    await expect(render).toBeFocused();
    generator.faults.missingNode = "MiniMaxH3ReferenceToVideo";
    await page.keyboard.press("Enter");
    const alert = settings.getByRole("alert");
    await expect(alert).toContainText("MiniMaxH3ReferenceToVideo");
    await expect(alert).toBeInViewport({ ratio: 1 });
    await fixed();
    generator.faults.missingNode = "";
    await render.press("Enter");
    const player = monitor.getByLabel("Take player");
    await expect(player).toBeInViewport({ ratio: 1, timeout: 30000 });
    await expect(monitor.getByText("872", { exact: true })).toBeVisible();
    await expect(monitor).toContainText("362 frames");
    const original = await player.getAttribute("src");
    const next = "Move through <Picture 1>. ".repeat(65) + "x".repeat(500);
    await prompt.fill(next);
    await fixed();
    await expect(player).toHaveAttribute("src", original ?? "");
    await expect(prompt).toHaveValue(next);
    await expect(
      page.getByRole("button", { name: "Take 1 · ready" }),
    ).toBeInViewport({ ratio: 1 });
    expect(generator.submissions).toHaveLength(1);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
