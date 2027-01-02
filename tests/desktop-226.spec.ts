import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

for (const count of [1, 2]) {
  test(`Review ${count} drafted reference ${count === 1 ? "prompt" : "prompts"} by keyboard before generating`, async ({
    page,
  }, info) => {
    const studio = await startStudio(info.outputPath("library"));
    try {
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await page.goto(studio.url);
      await page.getByLabel("Project name").fill("Early train");
      await button("Create project").click();
      if (count === 1) {
        await button("Choose images").click();
        await page
          .getByLabel("Import reference")
          .setInputFiles("examples/cyclist/signal-box.jpg");
        await expect(button("signal-box.jpg")).toBeVisible();
        await page.getByLabel("Reference category").selectOption("Prop");
        await button("Close images").click();
      }
      const scenario = page.getByLabel("Scenario");
      await scenario.fill("A cyclist waits for a train.");
      const plan = button("Plan shots");
      const initial = await scenario.boundingBox();
      const actions = await plan.boundingBox();
      const permission = page.getByLabel("Allow automatic image generation");
      const allowed = await permission.isChecked();
      await button("Create missing references").press("Enter");
      const generate = button(
        `Generate ${count} image${count === 1 ? "" : "s"}`,
      );
      await expect(generate).toBeDisabled();
      let submissions = 0;
      await page.route("**/storyboard/references", (route) => {
        submissions++;
        return route.fulfill({
          status: 400,
          json: { error: "Generator offline" },
        });
      });
      const character = "A rider in a gold jacket. ".repeat(40);
      await page.route("**/storyboard/reference-prompts", (route) =>
        route.fulfill({
          json: {
            Character: character,
            ...(count === 2 && { Setting: "A quiet station" }),
          },
        }),
      );
      await button("Draft image prompts").press("Enter");
      await expect(button("Replace prompts with planner drafts")).toBeFocused();
      for (const role of count === 1
        ? ["Character"]
        : ["Character", "Setting"]) {
        await page.keyboard.press("Tab");
        const prompt = page.getByLabel(`${role} image prompt`);
        await expect(prompt).toBeFocused();
        for (const control of [
          prompt,
          generate,
          permission,
          plan,
          scenario,
          page.getByLabel("Reference image quality"),
        ])
          await expect(control).toBeInViewport({ ratio: 0.999 });
        if (role === "Character") await prompt.fill("Rider in blue");
      }
      expect(await scenario.boundingBox()).toEqual(initial);
      expect(await plan.boundingBox()).toEqual(actions);
      expect(await permission.isChecked()).toBe(allowed);
      expect(submissions).toBe(0);
      await page.keyboard.press("Tab");
      const quality = page.getByLabel("Reference image quality");
      await expect(quality).toBeFocused();
      await quality.selectOption("low");
      await page.keyboard.press("Tab");
      await expect(generate).toBeFocused();
      const request = page.waitForRequest("**/storyboard/references");
      await page.keyboard.press("Enter");
      const data = (await request).postDataJSON();
      expect(data.Character).toBe("Rider in blue");
      expect(data.Setting).toBe(count === 2 ? "A quiet station" : undefined);
      expect(data.quality).toBe("low");
      await expect(page.getByText("Generator offline")).toBeInViewport();
      await expect(generate).toBeEnabled();
      await expect(quality).toHaveValue("low");
      expect(submissions).toBe(1);
    } finally {
      await studio.stop();
    }
  });
}
