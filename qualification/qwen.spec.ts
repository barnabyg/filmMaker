import { backend } from "../server/generator.ts";
import { test, expect } from "@playwright/test";
import { openStandaloneTestRender, startStudio } from "../tests/studio.ts";

test("a Wan render releases Qwen4 until the next local plan", async ({
  page,
}, info) => {
  test.setTimeout(3 * 60 * 60 * 1000);
  const studio = await startStudio(info.outputPath("library"), backend);
  const settings = async () =>
    (await page.request.get(`${studio.url}/api/configuration/planner`)).json();
  try {
    expect((await settings()).managedQwen).toBe(true);
    await page.goto(`${studio.url}/configuration`);
    if ((await settings()).provider !== "local") {
      await page.getByLabel("LLM provider").selectOption("local");
      await page.getByRole("button", { name: "Save planner" }).click();
    }
    await expect(
      page.getByRole("button", { name: "Check planner" }),
    ).toBeVisible();
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Qwen4 GPU handoff");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await page.getByRole("button", { name: "Plan from a brief" }).click();

    const alert = page.getByRole("alert");
    const activity = page.getByRole("status", { name: "Studio status" });
    await expect(activity).toContainText("Local · Qwen4 35B");
    const plan = async () => {
      await page.getByRole("button", { name: "Create", exact: true }).click();
      await page
        .getByLabel("Scenario")
        .fill(
          "A cyclist crosses the bridge at sunrise in one five-second Wan text shot.",
        );
      await page.getByLabel("Target runtime").fill("5");
      await page.getByRole("button", { name: "Plan shots" }).click();
      await expect(activity).toContainText("Loading Qwen4", {
        timeout: 180000,
      });
      await expect(activity).toContainText("Qwen4 loading");
      await expect(
        page.getByRole("button", { name: "Planning shots…" }),
      ).toBeDisabled();
      const proposal = page.getByRole("region", { name: "Proposed changes" });
      await expect(proposal.or(alert)).toBeVisible({ timeout: 30 * 60 * 1000 });
      if (await alert.count()) throw Error(await alert.innerText());
      await expect(activity).toContainText("Idle");
      await expect(activity).toContainText("Qwen4 loaded");
      expect((await settings()).localModel).toContain("koboldcpp/Qwen4");
    };
    if (!(await settings()).localModel) {
      await plan();
      await page.getByRole("button", { name: "Discard proposal" }).click();
    }
    expect((await settings()).localModel).toContain("koboldcpp/Qwen4");
    await openStandaloneTestRender(page);
    await page
      .getByLabel("Workflow", { exact: true })
      .selectOption("wan-text@1");
    await page
      .getByLabel("Shot prompt")
      .fill(
        "A red bicycle beside a stone bridge at sunrise. Mist rises from the river.",
      );
    await page.getByLabel("Seed", { exact: true }).fill("3417");
    await page.getByRole("button", { name: "Render test take" }).click();
    await expect(activity).toContainText("Unloading Qwen4", { timeout: 60000 });
    await expect(activity).toContainText("Qwen4 unloading");
    await expect(activity).toContainText("Wan 2.2 · Video", {
      timeout: 180000,
    });
    const player = page.getByLabel("Take player");
    await expect(player.or(alert)).toBeVisible({ timeout: 2 * 60 * 60 * 1000 });
    if (await alert.count()) throw Error(await alert.innerText());
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.videoWidth))
      .toBe(480);
    expect((await settings()).localModel).toBeUndefined();
    await expect(activity).toContainText("Qwen4 unloaded");
    await expect(activity).toContainText("Idle");
    console.log("Wan video ready, Qwen4 offline");
    await plan();
    await page.getByRole("button", { name: "Apply proposal" }).click();
  } finally {
    await studio.stop();
  }
});
