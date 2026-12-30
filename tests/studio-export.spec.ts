import { createHash } from "node:crypto";
import { recording } from "./recording.ts";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";
import { ZipReader, Uint8ArrayReader, Uint8ArrayWriter } from "@zip.js/zip.js";
import { startStudio } from "./studio.ts";

async function download(page: Page) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download ZIP" }).click();
  const result = await pending;
  expect(result.suggestedFilename()).toMatch(/\.zip$/);
  const reader = new ZipReader(
    new Uint8ArrayReader(await readFile(await result.path())),
  );
  const files = new Map<string, Buffer>();
  for (const entry of await reader.getEntries()) {
    if (entry.directory || files.has(entry.filename))
      throw new Error(entry.filename);
    files.set(
      entry.filename,
      Buffer.from(
        await entry.getData(new Uint8ArrayWriter(), { checkSignature: true }),
      ),
    );
  }
  await reader.close();
  return { files, manifest: JSON.parse(String(files.get("manifest.json"))) };
}

test("entire collection carries both libraries without project or retired data", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    async function save(path: string, name: string) {
      const response = await page.request.post(`${studio.url}/api/${path}`, {
        data: { name },
      });
      expect(response.ok()).toBeTruthy();
      return response.json();
    }
    const character = await save("characters", "Shaw");
    const setting = await save("settings", "Station");
    await save("projects", "Private film");
    const retired = await save("characters", "Retired");
    expect(
      (
        await page.request.post(
          `${studio.url}/api/characters/${retired.id}/retire`,
          { data: retired },
        )
      ).ok(),
    ).toBeTruthy();
    await page.goto(`${studio.url}/characters`);
    const button = page.getByRole("button", { name: "Export library" });
    await expect(button).toBeVisible();
    await button.click();
    const { files, manifest } = await download(page);
    expect([...files.keys()]).toEqual(["manifest.json"]);
    expect(manifest).toEqual({
      version: 1,
      entries: [
        {
          kind: "character",
          id: character.id,
          currentRevisionId: character.revisionId,
          revisions: [character],
        },
        {
          kind: "setting",
          id: setting.id,
          currentRevisionId: setting.revisionId,
          revisions: [setting],
        },
      ],
    });
  } finally {
    await studio.stop();
  }
});

test("mixed export keeps original bytes through portrait and recording replacements", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const [before, after, view] = await Promise.all(
      ["rider", "approach", "signal-box"].map((name) =>
        readFile(`examples/cyclist/${name}.jpg`),
      ),
    );
    const oldVoice = recording("wav"),
      newVoice = recording("mp3", 1, 660);
    const upload = (bytes: Buffer) => ({
      filename: "photo.jpg",
      src: `data:image/jpeg;base64,${bytes.toString("base64")}`,
    });
    const images = (bytes: Buffer, description: string) => ({
      items: [
        { id: "temp", description, removed: false, upload: upload(bytes) },
      ],
      defaultId: "temp",
    });
    const voice = (file: typeof oldVoice) => ({
      filename: file.name,
      base64: file.buffer.toString("base64"),
    });
    const save = async (path: string, data: unknown) => {
      const result = await page.request.post(`${studio.url}/api/${path}`, {
        data,
      });
      expect(result.ok()).toBeTruthy();
      return result.json();
    };
    const first = await save("characters", {
      name: "Shaw",
      notes: "Host",
      images: images(before, "Profile"),
      voiceChange: voice(oldVoice),
    });
    const last = await save("characters", {
      ...first,
      appearance: "Grey hair",
      costume: "Cape",
      images: {
        ...first.images,
        items: [{ ...first.images.items[0], upload: upload(after) }],
      },
      voiceChange: voice(newVoice),
    });
    const hall = images(view, "Hall");
    hall.items[0].upload.filename = "C:\\private\\photo.jpg";
    const invalid = await page.request.post(`${studio.url}/api/settings`, {
      data: { name: "Station", images: hall },
    });
    expect(invalid.status()).toBe(400);
    hall.items[0].upload.filename = "photo.jpg";
    const place = await save("settings", {
      name: "Station",
      layout: "Arcade",
      features: "Bell",
      images: hall,
    });
    expect(place.images.items[0].versions[0].media.filename).toBe("photo.jpg");
    const privateVoice = recording("wav", 1, 990);
    const other = await save("characters", {
      name: "Guest",
      voiceChange: voice(privateVoice),
    });
    const extra = await save("settings", {
      name: "Platform",
      images: images(view, "Shared bytes"),
    });
    await page.goto(`${studio.url}/settings`);
    await page.getByRole("button", { name: "Export library" }).click();
    const scope = page.getByLabel("Export scope");
    await expect(scope).toBeVisible();
    await scope.selectOption("selection");
    await expect(
      page.getByRole("button", { name: "Download ZIP" }),
    ).toBeDisabled();
    await page.getByRole("checkbox", { name: /Shaw/ }).check();
    await page.getByRole("checkbox", { name: /Station/ }).check();
    const people = [before, after, oldVoice.buffer, newVoice.buffer];
    const expected = [
      {
        kind: "character",
        id: first.id,
        currentRevisionId: last.revisionId,
        revisions: [first, last],
      },
      {
        kind: "setting",
        id: place.id,
        currentRevisionId: place.revisionId,
        revisions: [place],
      },
    ];
    for (const [choice, entries, originals] of [
      ["selection", expected, [...people, view]],
      [
        "characters",
        [
          expected[0],
          {
            kind: "character",
            id: other.id,
            currentRevisionId: other.revisionId,
            revisions: [other],
          },
        ],
        [...people, privateVoice.buffer],
      ],
      [
        "settings",
        [
          expected[1],
          {
            kind: "setting",
            id: extra.id,
            currentRevisionId: extra.revisionId,
            revisions: [extra],
          },
        ],
        [view],
      ],
    ] as const) {
      if (choice !== "selection") await scope.selectOption(choice);
      await expect(
        page.getByRole("button", { name: "Download ZIP" }),
      ).toBeEnabled();
      const { files, manifest } = await download(page);
      expect(manifest).toEqual({ version: 1, entries });
      expect(files.size).toBe(originals.length + 1);
      for (const bytes of originals) {
        const path = `media/${createHash("sha256").update(bytes).digest("hex")}`;
        expect(files.get(path)?.equals(bytes), path).toBe(true);
      }
    }
  } finally {
    await studio.stop();
  }
});
