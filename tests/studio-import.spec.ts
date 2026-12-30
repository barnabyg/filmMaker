import { ZipWriter, Uint8ArrayReader, Uint8ArrayWriter } from "@zip.js/zip.js";
import { createHash, randomUUID } from "node:crypto";
import { request } from "node:http";
import { once } from "node:events";

import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";
import { recording } from "./recording.ts";
import { readFile } from "node:fs/promises";

test("preview, cancel and restore both libraries from an independent backup", async ({
  page,
}, info) => {
  const library = info.outputPath("destination");
  let studio = await startStudio(info.outputPath("source"));
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const archive = page.getByLabel("Studio ZIP");
  const voice = recording("wav");
  const original = await readFile("examples/cyclist/rider.jpg");
  try {
    const save = async (path: string, data: unknown) => {
      const result = await page.request.post(`${studio.url}/api/${path}`, {
        data,
      });
      expect(result.ok()).toBeTruthy();
      return result.json();
    };
    const first = await save("characters", {
      name: "Shaw",
      notes: "Professor",
      voiceChange: {
        filename: voice.name,
        base64: voice.buffer.toString("base64"),
      },
      images: {
        defaultId: "draft",
        items: [
          {
            id: "draft",
            description: "Profile",
            removed: false,
            upload: {
              filename: "one.jpg",
              src: `data:image/jpeg;base64,${original.toString("base64")}`,
            },
          },
        ],
      },
    });
    const second = await save("characters", {
      ...first,
      images: {
        ...first.images,
        items: [
          {
            ...first.images.items[0],
            upload: {
              filename: "two.jpg",
              src:
                "data:image/jpeg;base64," +
                (await readFile("examples/cyclist/approach.jpg")).toString(
                  "base64",
                ),
            },
          },
        ],
      },
    });
    const setting = await save("settings", {
      name: "Station",
      layout: "Arches",
      images: {
        defaultId: "view",
        items: [
          {
            id: "view",
            description: "Ticket office",
            removed: false,
            upload: {
              filename: "hall.jpg",
              src: `data:image/jpeg;base64,${original.toString("base64")}`,
            },
          },
        ],
      },
    });
    await page.goto(`${studio.url}/characters`);
    await button("Export library").click();
    const pending = page.waitForEvent("download");
    await button("Download ZIP").click();
    const path = await (await pending).path();
    await studio.stop();
    studio = await startStudio(library);
    await page.goto(`${studio.url}/settings`);
    const preview = async () => {
      await button("Import library").click();
      await archive.setInputFiles(path);
    };
    await preview();
    await expect(page.getByText(/2 entries.*3 media files/)).toBeVisible();
    await expect(page.getByText(/Add.*Station/)).toBeVisible();
    await button("Cancel import").click();
    await expect(page.getByRole("button", { name: /Station/ })).toHaveCount(0);
    await preview();
    await button("Confirm import").click();
    await expect(page.getByRole("button", { name: /Station/ })).toBeVisible();
    await studio.stop();
    studio = await startStudio(library);
    const list = async (path: string) =>
      (await page.request.get(`${studio.url}/api/${path}`)).json();
    expect(await list("characters")).toEqual([second]);
    expect(await list("settings")).toEqual([setting]);
    await page.goto(`${studio.url}/characters`);
    await preview();
    await expect(page.getByText(/Skip.*Shaw/)).toBeVisible();
    await button("Confirm import").click();
    await expect(archive).toHaveCount(0);
    expect(await list("characters")).toEqual([second]);
    await page.getByRole("button", { name: /Shaw/ }).click();
    const audio = await page
      .getByLabel("Voice preview")
      .evaluate(async (el: HTMLAudioElement) => {
        await el.play();
        return el.src;
      });
    expect(
      (await (await page.request.get(audio)).body()).equals(voice.buffer),
    ).toBeTruthy();
    await button("Restore portrait 1 version 1").click();
    await button("Save Character").click();
    const image = await page
      .getByRole("button", { name: /Shaw/ })
      .locator("img")
      .getAttribute("src");
    expect(
      (await (await page.request.get(studio.url + image)).body()).equals(
        original,
      ),
    ).toBeTruthy();
  } finally {
    await studio.stop();
  }
});

async function zip(manifest: unknown, files: [string, Buffer, number?][] = []) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    useWebWorkers: false,
  });
  await writer.add(
    "manifest.json",
    new Uint8ArrayReader(Buffer.from(JSON.stringify(manifest))),
  );
  for (const [name, bytes, externalFileAttributes] of files)
    await writer.add(name, new Uint8ArrayReader(bytes), {
      externalFileAttributes,
    });
  return Buffer.from(await writer.close());
}
const headers = { "Content-Type": "application/octet-stream" };
function place() {
  const id = randomUUID(),
    revisionId = randomUUID();
  return {
    kind: "setting",
    id,
    currentRevisionId: revisionId,
    revisions: [
      {
        id,
        name: "Tower",
        layout: "",
        notes: "",
        features: "",
        revisionId,
        parentId: null,
        images: {
          revisionId: null,
          parentId: null,
          items: [],
          defaultId: null,
        },
      },
    ],
  };
}

test("rejects ambiguous ZIPs, malformed histories and damaged dependencies without changing the library", async ({
  request,
}, info) => {
  const studio = await startStudio(info.outputPath("destination"));
  try {
    const local = await (
      await request.post(`${studio.url}/api/settings`, {
        data: { name: "Keep" },
      })
    ).json();
    const entry = place(),
      rev = entry.revisions[0];
    const manifest = { version: 1, entries: [entry] };
    const bad = async (data: Buffer, reason: RegExp) => {
      const result = await request.post(`${studio.url}/api/studio-import`, {
        data,
        headers,
      });
      expect.soft(result.status(), reason.source).toBe(400);
      expect.soft((await result.json()).error, reason.source).toMatch(reason);
    };
    await bad(await zip({ ...manifest, version: 2 }), /version/i);
    await bad(await zip(manifest, [["../bad", Buffer.from("bad")]]), /unsafe/i);
    const name = `media/${"a".repeat(64)}`;
    await bad(
      await zip(manifest, [[name, Buffer.from("bad"), 0xa1ff0000]]),
      /link/i,
    );
    await bad(
      await zip(manifest, [[name, Buffer.alloc(32 * 1024 * 1024 + 1)]]),
      /limit/i,
    );
    await bad(
      await zip({ ...manifest, entries: [entry, entry] }),
      /duplicate/i,
    );
    for (const patch of [
      { parentId: randomUUID() },
      { id: randomUUID() },
      { images: { ...rev.images, defaultId: randomUUID() } },
    ])
      await bad(
        await zip({
          version: 1,
          entries: [place(), { ...entry, revisions: [{ ...rev, ...patch }] }],
        }),
        /Tower.*(parent|identity|default)/i,
      );
    const bytes = Buffer.from("89504e470d0a1a0a", "hex");
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const item = {
      id: randomUUID(),
      description: "Broken",
      removed: false,
      versions: [
        {
          revisionId: randomUUID(),
          parentId: null,
          description: "Broken",
          media: {
            filename: "broken.png",
            size: bytes.length,
            sha256,
            mediaType: "image/png",
          },
        },
      ],
    };
    const withImage = {
      version: 1,
      entries: [
        place(),
        {
          ...entry,
          revisions: [
            {
              ...rev,
              images: {
                ...rev.images,
                revisionId: randomUUID(),
                items: [item],
              },
            },
          ],
        },
      ],
    };
    await bad(await zip(withImage), /Tower.*missing/i);
    await bad(
      await zip(withImage, [[`media/${sha256}`, Buffer.alloc(bytes.length)]]),
      /Tower.*checksum/i,
    );
    await bad(
      await zip(withImage, [[`media/${sha256}`, bytes]]),
      /Tower.*broken.png/i,
    );
    expect(
      await (await request.get(`${studio.url}/api/settings`)).json(),
    ).toEqual([local]);
  } finally {
    await studio.stop();
  }
});

test("stale, conflicting and interrupted commits preserve the previous library on restart", async ({
  page,
}, info) => {
  const directory = info.outputPath("library");
  let studio = await startStudio(directory);
  try {
    const url = `${studio.url}/api/studio-import`;
    const entry = place();
    const data = await zip({ version: 1, entries: [entry, place()] });
    async function preview(data: Buffer) {
      const response = await page.request.post(url, { data, headers });
      expect(response.ok()).toBeTruthy();
      return { ...headers, "X-Studio-Preview": (await response.json()).token };
    }
    const stale = await preview(data);
    const existing = await (
      await page.request.post(`${studio.url}/api/settings`, {
        data: { name: "Keep" },
      })
    ).json();
    const changed = await page.request.post(url, { data, headers: stale });
    expect(changed.status()).toBe(400);
    expect((await changed.json()).error).toMatch(/changed/i);
    const conflict = await zip({
      version: 1,
      entries: [
        entry,
        {
          kind: "setting",
          id: existing.id,
          currentRevisionId: existing.revisionId,
          revisions: [{ ...existing, name: "Unsafe overwrite" }],
        },
      ],
    });
    const refused = await page.request.post(url, {
      data: conflict,
      headers: await preview(conflict),
    });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).error).toMatch(/conflict/i);
    const colliding = place();
    colliding.revisions[0].revisionId = existing.revisionId;
    colliding.currentRevisionId = existing.revisionId;
    const collision = await page.request.post(url, {
      data: await zip({ version: 1, entries: [entry, colliding] }),
      headers,
    });
    expect.soft(collision.status()).toBe(400);
    const upload = request(url, {
      method: "POST",
      headers: {
        ...(await preview(data)),
        "Content-Length": data.length,
        Expect: "100-continue",
      },
    });
    upload.on("error", () => {});
    const ready = once(upload, "continue", {
      signal: AbortSignal.timeout(30000),
    });
    upload.flushHeaders();
    await ready;
    upload.write(data.subarray(0, -1));
    await studio.stop();
    upload.destroy();
    studio = await startStudio(directory);
    expect(
      await (await page.request.get(`${studio.url}/api/settings`)).json(),
    ).toEqual([existing]);
  } finally {
    await studio.stop();
  }
});
