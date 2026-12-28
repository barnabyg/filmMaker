import { test, expect } from "@playwright/test";
import { backend } from "../server/generator.ts";
import { startStudio } from "../tests/studio.ts";

test("Wan stills release GPU memory before local planning for MiniMax H3", async ({
  page,
}, info) => {
  test.setTimeout(4 * 60 * 60 * 1000);
  const studio = await startStudio(info.outputPath("library"), backend);
  try {
    const config = `${studio.url}/api/configuration/planner`;
    expect((await (await page.request.get(config)).json()).managedQwen).toBe(
      true,
    );
    await expect(
      await page.request.post(config, { data: { provider: "local" } }),
    ).toBeOK();
    await page.goto(studio.url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Project name").fill("H3 reference handoff");
    await button("Create project").click();
    await page.getByText("Planning options", { exact: true }).click();
    await page
      .getByLabel("Scenario")
      .fill(
        "One five-second shot. A cyclist in a yellow raincoat walks through a railway station at dusk. We hear footsteps.",
      );
    await page.getByLabel("Target runtime").fill("5");
    await page
      .getByLabel("Visual style")
      .fill("Naturalistic cinematic photography");
    await button("Create missing references").click();
    const drafted = page.waitForResponse(
      (r) => r.url().endsWith("/storyboard/reference-prompts"),
      { timeout: 45 * 60 * 1000 },
    );
    await button("Draft image prompts").click();
    const draft = await drafted;
    expect(draft.ok(), await draft.text()).toBe(true);
    const prompts = await draft.json();
    await expect(page.getByLabel("Character image prompt")).toHaveValue(
      prompts.Character,
    );
    await expect(page.getByLabel("Setting image prompt")).toHaveValue(
      prompts.Setting,
    );
    expect(prompts.Character).not.toBe(prompts.Setting);
    console.log("Qwen4 prompts", prompts);
    const generated = page.waitForResponse(
      (r) => r.url().endsWith("/storyboard/references"),
      { timeout: 90 * 60 * 1000 },
    );
    await button("Generate 2 images").click();
    const result = await (await generated).json();
    expect(result.error).toBe("");
    expect(
      new Set(
        result.created.map(
          (r: { image: { sha256: string } }) => r.image.sha256,
        ),
      ).size,
    ).toBe(2);
    for (const name of ["Character reference", "Setting reference"])
      await expect
        .poll(() =>
          page
            .getByRole("img", { name })
            .evaluate((img: HTMLImageElement) => [
              img.naturalWidth,
              img.naturalHeight,
            ]),
        )
        .toEqual([960, 544]);
    expect(
      (await (await page.request.get(config)).json()).localModel,
    ).toBeUndefined();
    const { devices } = await (
      await page.request.get(`${backend}/system_stats`)
    ).json();
    expect(devices[0].torch_vram_total).toBeLessThan(512 * 1024 * 1024);
    console.log(
      "Two Wan stills saved. ComfyUI torch bytes",
      devices[0].torch_vram_total,
    );
    const planned = page.waitForResponse(
      (r) => r.url().endsWith("/storyboard/plan"),
      { timeout: 75 * 60 * 1000 },
    );
    await button("Plan shots").click();
    const response = await planned;
    expect(response.ok(), await response.text()).toBe(true);
    expect(
      (await (await page.request.get(config)).json()).localModel,
    ).toContain("koboldcpp/Qwen4");
    await expect(
      page.getByRole("region", { name: "Proposed changes" }),
    ).toContainText("MiniMax H3");
    await button("Apply proposal").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      /Saved revision 1/,
    );
  } finally {
    await studio.stop();
  }
});
