import { expect, test as base } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";
import { h3Clip, h3Shot, wanClip } from "./footage.ts";

export const test = base.extend<{
  silent: boolean;
  toneSeconds: number;
  studio: Awaited<ReturnType<typeof startGenerator>>;
}>({
  silent: false,
  toneSeconds: 10.125,
  studio: async ({ page, silent, toneSeconds }, use, info) => {
    const generator = await startGenerator(info.outputPath("backend"));
    generator.release();
    const app = await startStudio(info.outputPath("library"), generator.url);
    try {
      generator.outputOverrides.set(
        1,
        await h3Clip(
          info.outputPath("d1.mp4"),
          "512x288",
          "blue",
          silent,
          toneSeconds,
        ),
      );
      generator.outputOverrides.set(
        2,
        await wanClip(info.outputPath("d2.mp4"), "512:288", 17),
      );
      await page.goto(app.url);
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      const { id } = await (
        await page.request.post(`${app.url}/api/projects`, {
          data: { name: "Harbour" },
        })
      ).json();
      const endpoint = `${app.url}/api/projects/${id}`;
      const board = await page.request.post(`${endpoint}/storyboard`, {
        data: {
          ...blankStoryboard(),
          filmPreset: "wide-large",
          shots: [
            {
              ...blankShot(),
              ...(await h3Shot(page, endpoint, "Rain on a stone pier", 4)),
            },
            { ...blankShot(), profile: "wan-text@1", prompt: "A boat rocks" },
          ],
        },
      });
      expect(board.ok()).toBeTruthy();
      await page.goto(`${app.url}?project=${id}`);
      await button("Render").click();
      await button("Render draft").click();
      await button("Review cut").click({ timeout: 60000 });
      await use(generator);
    } finally {
      await app.stop();
      await generator.stop();
    }
  },
});
