import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

for (const kind of ["Character", "Setting"]) {
  test(`${kind} editor keeps actions visible while scrolling the library`, async ({
    page,
  }, info) => {
    const studio = await startStudio(info.outputPath("library"));
    try {
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      await page.goto(studio.url);
      await page.getByLabel("Project name").fill("Arrival");
      await button("Create project").click();
      await button(`${kind}s`).click();
      const dialog = page.getByRole("dialog", { name: `${kind}s` });
      await button(`New ${kind}`).click();
      const name = dialog.getByLabel(`${kind} name`);
      await name.fill("Example");
      const save = button(`Save ${kind}`);
      await save.click();
      await dialog
        .getByRole("button", { name: /Example.*Edit in library/ })
        .click();
      await expect(name).toHaveValue("Example");
      const media = dialog.getByRole("group", {
        name: kind === "Character" ? "Portraits" : "Views",
      });
      expect(
        await media.evaluate((el) => el.getBoundingClientRect().left),
      ).toBeGreaterThan(
        await name.evaluate((el) => el.getBoundingClientRect().right),
      );
      await media
        .getByLabel(/^Upload/)
        .setInputFiles("examples/cast/alice.png");
      await expect(media.getByRole("img")).toBeVisible();
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 600 });
        await name.scrollIntoViewIfNeeded();
        await expect(save).toBeInViewport({ ratio: 1 });
        await button(`Delete ${kind}`).scrollIntoViewIfNeeded();
        await expect(save).toBeInViewport({ ratio: 1 });
        await expect(button("Cancel")).toBeInViewport({ ratio: 1 });
        expect(
          await dialog
            .locator(".gallery-scroll")
            .evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBe(0);
      }
      await button("Cancel").click();
      await expect(
        dialog.getByRole("heading", { name: `${kind}s`, exact: true }),
      ).toBeVisible();
    } finally {
      await studio.stop();
    }
  });
}
