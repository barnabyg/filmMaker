import { expect, test } from "@playwright/test";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";
import { h3Clip, h3Shot } from "./footage.ts";

test("review tools keep the playhead and export identifies the draft before approval", async ({
  page,
}, info) => {
  test.setTimeout(240000);
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const { id } = await (
      await page.request.post(`${studio.url}/api/projects`, {
        data: { name: "Pier" },
      })
    ).json();
    const endpoint = `${studio.url}/api/projects/${id}`;
    const saved = await page.request.post(`${endpoint}/storyboard`, {
      data: {
        ...blankStoryboard(),
        filmPreset: "wide-large",
        shots: [
          {
            ...blankShot(),
            ...(await h3Shot(page, endpoint, "Fog over the pier", 4)),
          },
        ],
      },
    });
    expect(saved.ok()).toBeTruthy();
    generator.outputOverrides.set(
      1,
      await h3Clip(info.outputPath("draft.mp4"), "512x288", "blue"),
    );
    await page.goto(`${studio.url}?project=${id}`);
    await button("Render").click();
    await button("Render draft for approval").click();
    await button("Review cut").click({ timeout: 60000 });
    const player = page.getByLabel("Draft player");
    const inspector = page.getByRole("tabpanel", { name: "Export" });
    const download = inspector.getByRole("link", { name: "Download draft" });
    await expect(download).toBeInViewport({ ratio: 1 });
    await expect(inspector).toContainText("512 × 288");
    await expect(button("Render final")).toBeInViewport({ ratio: 1 });
    await expect(player).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole("region", { name: "Cut timeline" }),
    ).toBeInViewport({ ratio: 1 });

    await expect(
      inspector.getByText("Earlier cuts", { exact: true }),
    ).toBeInViewport({ ratio: 1 });
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.duration))
      .toBe(4);
    const head = page.getByRole("slider", { name: "Playhead" });
    const monitor = page.getByRole("region", { name: "Cut monitor" });
    expect(
      await monitor.evaluate(
        (element) => element.scrollHeight - element.clientHeight,
      ),
    ).toBeLessThanOrEqual(1);
    await head.press("ArrowRight");
    const tab = (name: string) => page.getByRole("tab", { name, exact: true });
    await tab("Export").focus();
    for (const name of [
      "Retakes",
      "Compare & trim",
      "Picture",
      "Audio",
      "Repairs",
      "Export",
    ]) {
      await page.keyboard.press("ArrowRight");
      await expect(tab(name)).toBeFocused();
      await expect(page.getByRole("tabpanel", { name })).toBeVisible();
      await expect(player).toBeInViewport({ ratio: 1 });
      await expect(head).toHaveValue("1");
    }
    const draft = await player.getAttribute("src");
    const event = page.waitForEvent("download");
    await download.press("Enter");
    expect(await (await event).failure()).toBeNull();
    await page.reload();
    await button("Review & export").click();
    await expect(player).toHaveAttribute("src", String(draft));
    await expect(button("Render final")).toBeEnabled();
    expect(generator.submissions).toHaveLength(1);
    generator.outputOverrides.set(
      2,
      await h3Clip(info.outputPath("final.mp4"), "1024x576", "red"),
    );
    await button("Render final").press("Enter");
    await button("Review cut").click({ timeout: 60000 });
    await expect
      .poll(() =>
        page
          .getByLabel("Film player")
          .evaluate((v: HTMLVideoElement) => v.videoWidth),
      )
      .toBe(1024);
    await inspector.getByText("Earlier cuts", { exact: true }).press("Enter");
    await page.getByLabel("Compare with").selectOption({ index: 1 });
    const earlier = page.getByLabel("Earlier cut player");
    await expect(earlier).toHaveAttribute("src", String(draft));
    await expect
      .poll(() => earlier.evaluate((v: HTMLVideoElement) => v.videoWidth))
      .toBe(512);
    await expect(
      inspector.getByRole("link", { name: "Download film" }),
    ).not.toHaveAttribute("href", String(draft));
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
