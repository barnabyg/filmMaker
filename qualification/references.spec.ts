import { test, expect } from "@playwright/test";
import { backend } from "../server/generator.ts";
import { startStudio } from "../tests/studio.ts";

test("Wan stills release GPU memory before local planning for MiniMax H3", async ({
  page,
}, info) => {
  test.setTimeout(3 * 60 * 60 * 1000);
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
    await button("Plan from a brief").click();
    await page
      .getByLabel("Scenario")
      .fill(
        "One five-second shot. A cyclist in a yellow raincoat walks through a railway station at dusk. We hear footsteps.",
      );
    await page.getByLabel("Target runtime").fill("5");
    await button("Create missing references").click();
    await page
      .getByLabel("Character image prompt")
      .fill(
        "Portrait of an adult cyclist in a yellow raincoat and white helmet, plain grey background, natural light.",
      );
    await page
      .getByLabel("Setting image prompt")
      .fill(
        "An empty Victorian railway station at dusk, warm lamps, rain on the platform, wide angle photograph.",
      );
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
            .evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBe(640);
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
