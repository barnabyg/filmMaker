import { ZipWriter, Uint8ArrayReader, Uint8ArrayWriter } from "@zip.js/zip.js";
import { createHash, randomUUID } from "node:crypto";
import { request } from "node:http";
import { once } from "node:events";

import { expect, test } from "@playwright/test";
import { stationFilm } from "./studio-film.ts";
import { startGenerator } from "./generator.ts";
import { footage } from "./footage.ts";
import { generateFilm, startStudio } from "./studio.ts";
import { recording } from "./recording.ts";
import { readFile } from "node:fs/promises";

test("preview, cancel and restore both libraries from an independent backup", async ({
  page,
}, info) => {
  const library = info.outputPath("destination");
  const generator = await startGenerator(
    info.outputPath("renderer"),
    false,
    true,
  );
  generator.release();
  generator.outputOverrides.set(1, footage("blue", 5, true));
  const hall = await readFile("examples/cyclist/signal-box.jpg");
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
              src: `data:image/jpeg;base64,${hall.toString("base64")}`,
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
    await expect(page.getByText(/2 entries.*4 media files/)).toBeVisible();
    await expect(page.getByText(/Add.*Station/)).toBeVisible();
    await button("Cancel import").click();
    await expect(page.getByRole("button", { name: /Station/ })).toHaveCount(0);
    await preview();
    await button("Confirm import").click();
    await expect(page.getByRole("button", { name: /Station/ })).toBeVisible();
    await studio.stop();
    studio = await startStudio(library, generator.url);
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
    const { id } = await save("projects", { name: "Restored" });
    const actor = await save(
      `projects/${id}/cast`,
      (await list("characters"))[0],
    );
    const place = await save(
      `projects/${id}/settings`,
      (await list("settings"))[0],
    );
    await save(`projects/${id}/storyboard`, stationFilm(actor, place));
    await page.goto(`${studio.url}/?project=${id}`);
    await generateFilm(page);
    await expect(button("Review cut")).toBeVisible({ timeout: 60000 });
    await button("Review cut").click();
    const player = page.getByLabel("Film player");
    await player.evaluate(async (v: HTMLVideoElement) => v.play());
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0);
    const [graph] = generator.submissions;
    for (const [key, kind, bytes] of [
      ["ref_images.ref_image_0", "image", original],
      ["ref_images.ref_image_1", "image", hall],
      ["ref_audios.ref_audio_0", "audio", voice.buffer],
    ] as const) {
      const [node] = graph["136"].inputs[key] as string[];
      expect(
        generator.inputs.get(String(graph[node].inputs[kind]))?.equals(bytes),
        key,
      ).toBe(true);
    }
    await page.goto(`${studio.url}/characters`);
    await preview();
    const choice = page.getByLabel("Decision for Shaw");
    await expect(
      choice.locator("option", { hasText: "Import separate copy" }),
    ).toHaveCount(1);
    await choice.selectOption({ label: "Import separate copy" });
    await button("Confirm import").click();
    await expect(archive).toHaveCount(0);
    await studio.stop();
    studio = await startStudio(library);
    const [retained, copy] = await list("characters");
    expect(retained.id).toBe(first.id);
    expect(retained.images.items[0].versions).toHaveLength(3);
    expect(copy.id).not.toBe(first.id);
    expect(copy.voice.id).not.toBe(first.voice.id);
    expect(copy.voice.recording).toEqual(first.voice.recording);
    const portrait = copy.images.items[0];
    expect(portrait.id).not.toBe(first.images.items[0].id);
    expect(copy.images.defaultId).toBe(portrait.id);
    expect(portrait.versions[1].parentId).toBe(portrait.versions[0].revisionId);
    expect(portrait.versions[0].media).toEqual(
      first.images.items[0].versions[0].media,
    );
    await page.goto(`${studio.url}/characters`);
    await preview();
    await expect(page.getByText(/Skip.*Shaw/)).toBeVisible();
    await button("Confirm import").click();
    await expect(archive).toHaveCount(0);
    expect(await list("characters")).toEqual([retained, copy]);
    await page.getByRole("button", { name: /Shaw/ }).last().click();
    await button("Restore portrait 1 version 1").click();
    await button("Save Character").click();
    await expect
      .poll(
        async () =>
          (await list("characters"))[1].images.items[0].versions.length,
      )
      .toBe(3);
  } finally {
    await studio.stop();
    await generator.stop();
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
    const twice = await zip(manifest, [["manifest.jsoX", Buffer.from("{}")]]);
    for (
      let i = twice.indexOf("manifest.jsoX");
      i !== -1;
      i = twice.indexOf("manifest.jsoX", i + 1)
    )
      twice.write("manifest.json", i);
    await bad(twice, /duplicate/i);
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
    for (const codes of ["-A", "CK", "-X"]) {
      const forged = await page.request.post(url, {
        data: conflict,
        headers: { ...(await preview(conflict)), "X-Studio-Decisions": codes },
      });
      expect(forged.status()).toBe(400);
      expect((await forged.json()).error).toMatch(/conflict/i);
    }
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

test("review competing histories, cancel, recheck and adopt without losing local branches", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const api = `${studio.url}/api/`;
    const root = place();
    const local = {
      ...root.revisions[0],
      parentId: root.currentRevisionId,
      revisionId: randomUUID(),
      name: "Old town",
    };
    const incoming = { ...local, revisionId: randomUUID(), name: "Station" };
    const branch = (revision: typeof local) => ({
      ...root,
      currentRevisionId: revision.revisionId,
      revisions: [...root.revisions, revision],
    });
    const list = async () => (await page.request.get(`${api}settings`)).json();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const choose = page.getByRole("combobox", { name: /Decision for/ });
    const open = async (...entries: unknown[]) => {
      await button("Import library").click();
      await page.getByLabel("Studio ZIP").setInputFiles({
        name: "test.zip",
        mimeType: "application/zip",
        buffer: await zip({ version: 1, entries }),
      });
    };
    const confirm = async () => {
      await button("Confirm import").click();
      await expect(button("Import library")).toBeVisible();
    };
    await page.goto(`${studio.url}/settings`);
    await open(root);
    await confirm();
    await open(branch(local));
    await expect(page.getByText(/Newer descendant/)).toBeVisible();
    await choose.selectOption({ label: "Adopt incoming" });
    await confirm();
    expect(await list()).toEqual([local]);
    await open(root);
    await expect(page.getByText(/Older ancestor/)).toBeVisible();
    await confirm();
    expect(await list()).toEqual([local]);
    await open(branch(incoming));
    await expect(page.getByText(/Divergent histories/)).toBeVisible();
    await choose.selectOption({ label: "Adopt incoming" });
    await button("Cancel import").click();
    expect(await list()).toEqual([local]);
    await open(branch(incoming));
    await choose.selectOption({ label: "Adopt incoming" });
    await page.request.post(`${api}settings`, { data: { name: "Station" } });
    await button("Confirm import").click();
    await expect(page.getByRole("alert")).toContainText("changed");
    await button("Cancel import").click();
    await open(branch(incoming));
    await expect(page.getByText(/Same name/)).toBeVisible();
    await choose.selectOption({ label: "Keep local" });
    await confirm();
    expect(await list()).toContainEqual(local);
    await open(branch(incoming));
    await choose.selectOption({ label: "Adopt incoming" });
    await confirm();
    expect(await list()).toContainEqual(incoming);
    const backup = await (
      await page.request.post(`${api}studio-export`, { data: { scope: "all" } })
    ).body();
    const fresh = await startStudio(info.outputPath("fresh"));
    try {
      const url = `${fresh.url}/api/studio-import`;
      const res = await page.request.post(url, { data: backup, headers });
      expect(res.ok()).toBeTruthy();
      expect(
        (
          await page.request.post(url, {
            data: backup,
            headers: {
              ...headers,
              "X-Studio-Preview": (await res.json()).token,
            },
          })
        ).ok(),
      ).toBeTruthy();
      expect(
        await (await page.request.get(`${fresh.url}/api/settings`)).json(),
      ).toEqual(await list());
    } finally {
      await fresh.stop();
    }
  } finally {
    await studio.stop();
  }
});

test("oversized combined backup asks for a smaller selection before download", async ({
  request,
}, info) => {
  const studio = await startStudio(info.outputPath("large"));
  try {
    const url = `${studio.url}/api/studio-import`;
    // Each batch fits, but their combined manifest exceeds 16 MiB.
    const notes = "台".repeat(4000);
    for (let i = 0; i < 2; i++) {
      const entries = Array.from({ length: 240 }, () => {
        const entry = place();
        Object.assign(entry.revisions[0], {
          notes,
          layout: notes,
          features: notes,
        });
        return entry;
      });
      const data = await zip({ version: 1, entries });
      const preview = await request.post(url, { data, headers });
      expect(preview.ok()).toBeTruthy();
      const commit = await request.post(url, {
        data,
        headers: {
          ...headers,
          "X-Studio-Preview": (await preview.json()).token,
        },
      });
      expect(commit.ok()).toBeTruthy();
    }
    const result = await request.post(`${studio.url}/api/studio-export`, {
      data: { scope: "all" },
    });
    expect(result.status()).toBe(400);
    expect((await result.json()).error).toMatch(/fewer entries/i);
  } finally {
    await studio.stop();
  }
});
