import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

test("Draft a brief beside the planning choices and three selected references", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.goto(studio.url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Project name").fill("Platform 4");
    await button("Create project").click();
    await expect(button("Choose images")).toBeEnabled();
    await button("Choose images").press("Enter");
    const names = ["approach.jpg", "rider.jpg", "signal-box.jpg"];
    await page
      .getByLabel("Import reference")
      .setInputFiles(names.map((name) => `examples/cyclist/${name}`));
    await expect(button(names[2])).toBeVisible();
    await page.keyboard.press("Escape");
    const scenario = page.getByRole("textbox", { name: "Scenario" });
    const story =
      "A cyclist arrives at the station as the train pulls in. ".repeat(65) +
      "A".repeat(440);
    await scenario.fill(story);
    await page.keyboard.press("Tab");
    const runtime = page.getByLabel("Target runtime");
    await expect(runtime).toBeFocused();
    await runtime.fill("35");
    const style = page.getByLabel("Visual style");
    const permission = page.getByLabel("Allow automatic image generation");
    for (const control of [
      scenario,
      style,
      runtime,
      permission,
      button("Choose settings"),
      button("Choose characters"),
      button("Plan shots"),
      button("Plan timed beats"),
      button("Build storyboard manually"),
      page.getByText("Film format", { exact: true }),
    ]) {
      await expect(control).toBeInViewport({ ratio: 0.999 });
    }
    for (const name of names) {
      const image = page.getByLabel(`Plan with ${name}`);
      await expect(
        page
          .getByRole("region", { name: "Planning images" })
          .getByRole("img", { name }),
      ).toBeInViewport({ ratio: 0.999 });
      await expect(image).toBeChecked();
      await expect(image).toBeInViewport({ ratio: 0.999 });
    }
    const field = await scenario.boundingBox();
    if (!field) throw Error("Scenario unavailable");
    expect((await button("Choose settings").boundingBox())?.x).toBeLessThan(
      field.x,
    );
    expect((await runtime.boundingBox())?.x).toBeGreaterThan(
      field.x + field.width - 1,
    );
    expect((await style.boundingBox())?.height).toBeGreaterThanOrEqual(112);

    const look = "Copper light. ".repeat(40);
    await style.fill(look);
    await page.keyboard.press("Tab");
    const workflow = page.getByLabel("Planning workflow");
    await expect(workflow).toBeFocused();
    await workflow.selectOption("wan-text@1");
    await permission.press("Space");
    await expect(permission).toBeChecked();
    await button("Build storyboard manually").press("Enter");
    await expect(button("Add first shot")).toBeFocused();
    await button("Create").press("Enter");
    await expect(scenario).toHaveValue(story);
    await expect(style).toHaveValue(look);
    await page.route("**/storyboard/plan", (route) =>
      route.fulfill({ status: 400, json: { error: "Planner unavailable" } }),
    );
    const request = page.waitForRequest("**/storyboard/plan");
    await button("Plan timed beats").press("Enter");
    expect((await request).postDataJSON()).toMatchObject({
      guided: true,
      prepareReferences: true,
      defaults: { profile: "wan-text@1" },
      brief: { runtime: 35, scenario: story, style: look },
    });
  } finally {
    await studio.stop();
  }
});
