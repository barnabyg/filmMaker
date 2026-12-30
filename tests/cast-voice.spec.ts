import { recording } from "./recording.ts";
import { test, expect, type Locator } from "@playwright/test";
import { startStudio } from "./studio.ts";

async function play(audio: Locator) {
  await expect(audio).toBeVisible();
  await audio.evaluate(async (node: HTMLAudioElement) => {
    await node.play();
  });
  await expect
    .poll(() => audio.evaluate((node: HTMLAudioElement) => node.currentTime))
    .toBeGreaterThan(0);
  return audio.evaluate((node: HTMLAudioElement) => node.src);
}

test("Failed replacements leave the original playable and private to each project", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    async function assign(name: string, duration: number) {
      await page.goto(studio.url);
      await page.getByLabel("Project name").fill(name);
      await button("Create project").click();
      await button("Cast").click();
      await button("Create film-only character").click();
      await page
        .getByRole("dialog")
        .getByLabel("Name", { exact: true })
        .fill("Bob");
      const file = recording("wav", duration);
      await page
        .getByLabel("Upload voice reference for Bob")
        .setInputFiles(file);
      const url = await play(page.getByLabel("Voice preview for Bob"));
      expect(
        (await (await page.request.get(url)).body()).equals(file.buffer),
      ).toBe(true);
      await button("Add member").click();
      await button("Close Cast").click();
      await button("Save storyboard").click();
      await expect(page.getByLabel("Storyboard status")).toHaveText(
        "Saved revision 1",
      );
      const endpoint =
        studio.url +
        "/api/projects/" +
        new URL(page.url()).searchParams.get("project");
      const board = await (
        await page.request.get(`${endpoint}/storyboard`)
      ).json();
      return { url, endpoint, board };
    }
    const first = await assign("First", 1);
    const second = await assign("Second", 2);
    expect(
      (
        await page.request.get(
          first.url.replace(first.endpoint, second.endpoint),
        )
      ).status(),
    ).toBe(404);
    const foreign = await page.request.post(`${second.endpoint}/storyboard`, {
      data: { ...second.board, cast: first.board.cast },
    });
    expect(foreign.status()).toBe(400);
    const seek = await page.request.get(second.url, {
      headers: { Range: "bytes=16-47" },
    });
    expect(seek.status()).toBe(206);
    expect((await seek.body()).length).toBe(32);
    await button("Cast").click();
    await button("Edit Bob").click();
    const replace = page.getByLabel("Replace voice reference for Bob");
    for (const [buffer, message] of [
      [Buffer.alloc(0), /empty/],
      [Buffer.from("RIFF broken"), /decode/],
      [recording("flac").buffer, /decode/],
      [recording("wav", 31).buffer, /30 seconds/],
      [Buffer.alloc(16 * 1024 * 1024 + 1), /16 MiB/],
    ] as const) {
      await replace.setInputFiles({
        name: "bad.wav",
        mimeType: "audio/wav",
        buffer,
      });
      await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
        message,
      );
      expect(await play(page.getByLabel("Voice preview for Bob"))).toBe(
        second.url,
      );
    }
  } finally {
    await studio.stop();
  }
});

test("Cast keeps an uploaded voice through saving, renaming and reopening", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Radio");
    await button("Create project").click();
    await button("Cast").click();
    await button("Create film-only character").click();
    const name = page.getByRole("dialog").getByLabel("Name", { exact: true });
    await name.fill("Alice");
    await page.getByLabel("Voice number").fill("2");
    const upload = page.getByLabel("Upload voice reference for Alice");
    await expect(upload).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(upload).toBeFocused();
    await upload.setInputFiles(recording("wav"));
    await expect(page.getByRole("dialog")).toContainText("sample.wav · 1.0 s");
    const url = await play(page.getByLabel("Voice preview for Alice"));
    await button("Add member").click();
    await button("Edit Alice").click();
    await name.fill("Ally");
    await page.getByLabel("Default costume").fill("Blue shirt");
    await page
      .getByLabel("Import reference")
      .setInputFiles("examples/cast/alice.png");
    await button("alice.png").click();
    await button("Apply changes").click();
    await button("Close Cast").click();
    await button("Storyboard").click();
    await button("Add first shot").click();
    await page.getByLabel("Render prompt", { exact: true }).fill("Station");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await page.reload();
    await button("Cast").click();
    expect(await play(page.getByLabel("Voice preview for Ally"))).toBe(url);
    await button("Edit Ally").press("Enter");
    const replace = page.getByLabel("Replace voice reference for Ally");
    const sample = recording("mp3", 2);
    await replace.setInputFiles(sample);
    await expect(page.getByRole("dialog")).toContainText("sample.mp3 · 2.0 s");
    const replacement = await play(page.getByLabel("Voice preview for Ally"));
    expect(replacement).not.toBe(url);
    await button("Apply changes").click();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await page.reload();
    await button("Cast").click();
    await button("Remove voice reference for Ally").click();
    await expect(page.getByLabel("Voice preview for Ally")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await button("Close Cast").click();
    await button("Storyboard").click();
    await button("Manage images").click();
    await button("alice.png").click();
    await expect(button("Remove film image")).toBeDisabled();
    await expect(page.getByRole("dialog")).toContainText("Cast (Ally)");
    await button("Close images").click();
    await button("Cast").click();
    await button("Edit Ally").click();
    expect(await play(page.getByLabel("Voice preview for Ally"))).toBe(
      replacement,
    );
    await expect(button("Remove voice reference for Ally")).toBeVisible();
    await button("Remove voice reference for Ally").press("Enter");
    await expect(page.getByRole("dialog")).toContainText(
      "No voice reference assigned",
    );
    await button("Apply changes").click();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 3",
    );
    await page.reload();
    await button("Cast").click();
    await button("Edit Ally").click();
    await expect(page.getByLabel("Voice number")).toHaveValue("2");
    await expect(button("alice.png")).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByLabel("Upload voice reference for Ally"),
    ).toBeVisible();
    expect(await (await page.request.get(replacement)).body()).toEqual(
      sample.buffer,
    );
  } finally {
    await studio.stop();
  }
});
