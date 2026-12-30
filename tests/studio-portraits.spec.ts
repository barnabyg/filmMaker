import { recording } from "./recording.ts";
import { startGenerator } from "./generator.ts";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

test("portrait is saved with a new Character and serves the original after restart", async ({
  page,
}, info) => {
  const library = info.outputPath("library");
  let studio = await startStudio(library);
  try {
    await page.goto(`${studio.url}/characters`);
    await page.getByRole("button", { name: "New Character" }).click();
    await page.getByLabel("Character name").fill("Shaw");
    await page.getByLabel("Notes").fill("Station master");
    await page.getByLabel("Portrait description").fill("Yellow coat");
    await page
      .getByLabel("Upload portrait")
      .setInputFiles("examples/cyclist/rider.jpg");
    await expect(page.getByRole("img", { name: "Yellow coat" })).toBeVisible();
    await page.getByRole("button", { name: "Save Character" }).click();
    const shaw = page.getByRole("button", { name: "Shaw" });
    await expect(shaw).toBeVisible();
    await studio.stop();
    studio = await startStudio(library);
    await page.goto(`${studio.url}/characters`);
    const url = await shaw.locator("img").getAttribute("src");
    const image = await page.request.get(studio.url + url);
    expect(
      (await image.body()).equals(await readFile("examples/cyclist/rider.jpg")),
    ).toBe(true);
  } finally {
    await studio.stop();
  }
});

test("a generated portrait can be replaced and restored without losing the other angle", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("renderer"));
  const studio = await startStudio(info.outputPath("library"), generator.url);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const label = (name: string) => page.getByLabel(name, { exact: true });
  const shaw = page.getByRole("button", { name: /Shaw/ });
  const save = button("Save Character");
  try {
    await page.goto(`${studio.url}/characters`);
    await button("New Character").click();
    await label("Character name").fill("Shaw");
    await label("Notes").fill("Station master");
    const voice = recording("wav");
    await label("Upload voice reference").setInputFiles(voice);
    await label("Upload portrait").setInputFiles("examples/cyclist/rider.jpg");
    await label("Portrait description").fill("Side profile");
    await button("Generate portrait").click();
    await label("Default portrait 2").check();
    await save.click();
    const initial = await shaw.locator("img").getAttribute("src");
    const originalBytes = await (
      await page.request.get(studio.url + initial)
    ).body();
    await shaw.click();
    await label("Replace portrait 2").setInputFiles({
      name: "broken.png",
      mimeType: "image/png",
      buffer: Buffer.from("broken"),
    });
    await expect(page.getByRole("alert")).toContainText("PNG or JPEG");
    await expect(label("Default portrait 2")).toBeChecked();
    await expect(
      page.getByRole("img", { name: "Side profile" }),
    ).toHaveAttribute("src", String(initial));
    await label("Replace portrait 2").setInputFiles(
      "examples/cyclist/approach.jpg",
    );
    await label("Portrait 2 description").fill("Red scarf");
    await save.click();
    const replaced = await shaw.locator("img").getAttribute("src");
    expect(initial).not.toBe(replaced);
    await shaw.click();
    await button("Restore portrait 2 version 1").click();
    await save.click();
    const restored = await shaw.locator("img").getAttribute("src");
    expect(
      (await (await page.request.get(studio.url + restored)).body()).equals(
        originalBytes,
      ),
    ).toBe(true);
    await expect(shaw.locator("img")).toHaveAttribute("src", String(initial));
    await shaw.click();
    await expect(page.getByRole("textbox", { name: "Notes" })).toHaveValue(
      "Station master",
    );
    await expect(button("Restore portrait 2 version 2")).toBeVisible();
    await expect(button("Remove portrait 2")).toBeDisabled();
    await label("Clear default").check();
    await button("Remove portrait 2").click();
    await save.click();
    await expect(shaw).toHaveCount(1);
    await expect(shaw.locator("img")).toHaveCount(0);
    await shaw.click();
    await expect(label("Portrait 1 description")).toHaveValue("rider.jpg");
    const voiceUrl = await label("Voice preview").evaluate(
      (audio: HTMLAudioElement) => audio.src,
    );
    expect(
      (await (await page.request.get(voiceUrl)).body()).equals(voice.buffer),
    ).toBe(true);
    await button("Restore portrait 2").click();
    await expect(label("Portrait 2 description")).toHaveValue("Side profile");
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
test("invalid media never enters a Character's portable history", async ({
  request,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const url = studio.url + "/api/characters";
    const voice = recording("wav");
    for (const change of [
      ...["89504e470d0a1a0a", "ffd8ff"].map((hex) => ({
        images: {
          defaultId: "portrait",
          items: [
            {
              id: "portrait",
              description: "Profile",
              removed: false,
              upload: {
                filename: "profile.png",
                src:
                  "data:image/png;base64," +
                  Buffer.from(hex, "hex").toString("base64"),
              },
            },
          ],
        },
      })),
      {
        voiceChange: {
          filename: "../voice.wav",
          base64: voice.buffer.toString("base64"),
        },
      },
    ]) {
      const response = await request.post(url, {
        data: { name: "Shaw", ...change },
      });
      expect(response.status()).toBe(400);
    }
    expect(await (await request.get(url)).json()).toEqual([]);
  } finally {
    await studio.stop();
  }
});
