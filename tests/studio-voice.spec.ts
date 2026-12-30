import { expect, test } from "@playwright/test";
import { recording } from "./recording.ts";
import { startStudio } from "./studio.ts";

test("a speaker without a portrait keeps a playable voice across restart", async ({
  page,
}, info) => {
  const library = info.outputPath("library");
  let studio = await startStudio(library);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const speaker = page.getByRole("button", { name: "Narrator" });
  const original = recording("wav");
  try {
    await page.goto(`${studio.url}/characters`);
    await button("New Character").click();
    await page.getByLabel("Character name").fill("Narrator");
    await page.getByLabel("Notes").fill("Opening credits");
    const upload = page.getByLabel("Upload voice reference");
    await expect(upload).toBeVisible();
    await upload.setInputFiles(original);
    await page
      .getByLabel("Voice preview")
      .evaluate(async (audio: HTMLAudioElement) => audio.play());
    await button("Save Character").click();
    await expect(speaker).toBeVisible();
    await studio.stop();
    studio = await startStudio(library);
    await page.goto(`${studio.url}/characters`);
    await speaker.click();
    const url = await page
      .getByLabel("Voice preview")
      .evaluate(async (audio: HTMLAudioElement) => {
        await audio.play();
        return audio.src;
      });
    expect(
      (await (await page.request.get(url)).body()).equals(original.buffer),
    ).toBe(true);
    const replacement = recording("mp3", 1, 660);
    const replace = page.getByLabel("Replace voice reference");
    const save = button("Save Character");
    await replace.setInputFiles({
      ...original,
      buffer: Buffer.alloc(16 * 1024 * 1024 + 1),
    });
    await expect(page.getByRole("alert")).toContainText("16 MiB");
    await replace.setInputFiles(recording("wav", 31));
    await save.click();
    await expect(page.getByRole("alert")).toContainText("30 seconds");
    await replace.setInputFiles({
      ...original,
      buffer: Buffer.from("RIFF broken"),
    });
    await save.click();
    await expect(page.getByRole("alert")).toContainText(/decode/);
    await page
      .getByLabel("Saved voice")
      .evaluate(async (audio: HTMLAudioElement) => audio.play());
    await replace.setInputFiles(replacement);
    await button("Cancel").click();
    await speaker.click();
    await expect(page.getByLabel("Voice preview")).toHaveJSProperty("src", url);
    await replace.setInputFiles(replacement);
    await save.click();
    await speaker.click();
    const remove = button("Remove voice reference");
    await expect(remove).toBeVisible();
    await remove.click();
    await save.click();
    await expect(speaker).toBeVisible();
    await studio.stop();
    studio = await startStudio(library);
    await page.goto(`${studio.url}/characters`);
    await speaker.click();
    await expect(upload).toBeVisible();
    await expect(page.getByLabel("Voice preview")).toHaveCount(0);
    for (const recording of [original, replacement]) {
      await button(
        `Restore ${recording.name} · version ${recording === original ? 1 : 2}`,
      ).click();
      await save.click();
      await expect(speaker).toBeVisible();
      await page.reload();
      await speaker.click();
      await expect(page.getByLabel("Notes")).toHaveValue("Opening credits");
      const restored = await page
        .getByLabel("Voice preview")
        .evaluate(async (audio: HTMLAudioElement) => {
          await audio.play();
          return audio.src;
        });
      expect(
        (await (await page.request.get(restored)).body()).equals(
          recording.buffer,
        ),
      ).toBe(true);
    }
  } finally {
    await studio.stop();
  }
});
