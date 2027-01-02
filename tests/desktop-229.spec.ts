import { expect, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

test("inspect render inputs, correct a shot and submit only the chosen pass", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Boardwalk");
    await page.getByLabel("Full H3 takes").uncheck();
    await button("Create project").click();
    await button("Storyboard").click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await button("Add shot").click();
    const prompt = page.getByLabel("Render prompt", { exact: true });
    await prompt.fill("Waves break");
    await button("Add shot").click();
    await button("Render").press("Enter");
    const order = page.getByRole("table", { name: "Render order" });
    await expect(order.getByRole("columnheader")).toHaveText([
      "Order",
      "Shot",
      "Duration",
      "Workflow profile",
      "References",
      "Warnings",
    ]);
    await button("Inspect shot 1 · Waves break").press("Enter");
    await expect(
      page.getByRole("region", { name: "Inputs for shot 1" }),
    ).toContainText("Waves break");
    await order
      .getByRole("row")
      .last()
      .getByRole("button", { name: "Fix shot 2" })
      .press("Enter");
    await expect(prompt).toBeFocused();
    await expect(prompt).toHaveValue("");
    await prompt.fill("Gulls circle");
    await button("Save & continue to render").press("Enter");
    await expect(button("Render final now")).toBeEnabled();
    await expect(order.getByRole("row").last()).toContainText("Gulls circle");

    await button("Inspect shot 2 · Gulls circle").press("Enter");
    await expect(
      page.getByRole("region", { name: "Inputs for shot 2" }),
    ).toContainText("Gulls circle");
    const approval = button("Render draft for approval");
    await expect(approval).toHaveAccessibleDescription(
      /512 × 288.*1 pass.*unknown/i,
    );
    const rate = page.getByLabel("Film frame rate");
    await rate.fill("121");
    await button("Fix setting").press("Enter");
    await expect(rate).toBeFocused();
    await rate.fill("16");
    await page.getByLabel("Generation quality").selectOption("wide-large");
    await button("Save & continue to render").press("Enter");
    await expect(approval).toBeEnabled();
    await expect(approval).toHaveAccessibleDescription(
      /512 × 288.*1 pass.*1280 × 720.*approval.*unknown/i,
    );
    await expect(button("Render draft")).toHaveAccessibleDescription(
      /512 × 288.*1 pass.*unknown/i,
    );
    await expect(button("Render final now")).toHaveAccessibleDescription(
      /1280 × 720.*1 pass.*unknown/i,
    );
    for (const el of [
      approval,
      button("Render draft"),
      button("Render final now"),
      page.getByRole("region", { name: "Film summary" }),
    ]) {
      await expect(el).toBeInViewport({ ratio: 0.999 });
      expect(
        await el.evaluate((e) => e.scrollHeight - e.clientHeight),
      ).toBeLessThanOrEqual(1);
    }
    const actions: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/films"))
        actions.push(r.postDataJSON().action);
    });
    generator.faults.holdResponse = true;
    await approval.press("Enter");
    await expect.poll(() => generator.submissions.length).toBe(1);
    expect(actions).toEqual(["review-draft"]);
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});
