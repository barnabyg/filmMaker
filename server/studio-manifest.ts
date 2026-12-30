import { isDeepStrictEqual, promisify } from "node:util";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeFile, rm } from "node:fs/promises";
import { recordingFormat, decodeRecording } from "./voices.ts";
import { maxVoiceMiB } from "../shared/voice-reference.ts";
import type { Character, Setting } from "../shared/studio-library.ts";
import { emptyImages } from "../shared/studio-images.ts";

import { z } from "zod";
import { createHash } from "node:crypto";
import type { StudioManifest } from "../shared/studio-archive.ts";
import type { StudioMedia } from "../shared/studio-media.ts";
import { InputError } from "./http.ts";

const MiB = 1024 * 1024;
export const archiveLimits = {
  bytes: 256 * MiB,
  originals: 4096,
  manifestBytes: 16 * MiB,
  values: 500000,
  originalBytes: 32 * MiB,
};

const uuid = z.uuid().lowercase();
const revision = { revisionId: uuid, parentId: uuid.nullable() };
const label = z
  .string()
  .max(4000)
  .refine((s) => !!s.trim());
const mediaFields = {
  filename: label
    .max(255)
    .refine((s) => !/[\\/:]/.test(s) && s !== ".." && s !== "."),
  size: z.int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
};
const image = z.strictObject({
  ...mediaFields,
  mediaType: z.enum(["image/png", "image/jpeg"]),
});
const recording = z.strictObject({
  ...mediaFields,
  mediaType: z.enum(["audio/wav", "audio/mpeg"]),
  duration: z.number().positive().max(30),
});
const images = z.strictObject({
  revisionId: uuid.nullable(),
  parentId: uuid.nullable(),
  defaultId: uuid.nullable(),
  items: z.array(
    z.strictObject({
      id: uuid,
      description: label,
      removed: z.boolean(),
      versions: z
        .array(
          z.strictObject({ ...revision, media: image, description: label }),
        )
        .nonempty(),
    }),
  ),
});
const details = z.string().max(4000);
const common = {
  ...revision,
  id: uuid,
  name: label.max(200),
  notes: details,
  images,
};
const character = z.strictObject({
  ...common,
  appearance: details,
  costume: details,
  voice: z
    .strictObject({ ...revision, id: uuid, recording: recording.optional() })
    .optional(),
});
const setting = z.strictObject({
  ...common,
  layout: details,
  features: details,
});
const entry = { id: uuid, currentRevisionId: uuid };
const schema = z.strictObject({
  version: z.literal(1),
  entries: z
    .array(
      z.discriminatedUnion("kind", [
        z.strictObject({
          ...entry,
          kind: z.literal("character"),
          revisions: z.array(character).nonempty(),
        }),
        z.strictObject({
          ...entry,
          kind: z.literal("setting"),
          revisions: z.array(setting).nonempty(),
        }),
      ]),
    )
    .nonempty(),
});

function parse(raw: Uint8Array): StudioManifest {
  let data: unknown;
  let nodes = 0;
  try {
    data = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(raw),
      (_, value) => {
        if (++nodes > archiveLimits.values)
          throw new InputError("Manifest exceeds import limits.");
        return value;
      },
    );
  } catch (e) {
    if (e instanceof InputError) throw e;
    throw new InputError("Invalid manifest.json.");
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new InputError(
      `manifest.json ${issue.path.join(".")} — ${issue.message}`,
    );
  }
  return result.data;
}

type Snapshot = Character | Setting;
type Original = StudioMedia & { duration?: number };

export function validateHistory(
  entries: { id: string; currentRevisionId: string; revisions: Snapshot[] }[],
) {
  const ids = new Map<string, string>();
  for (const entry of entries) {
    const seen = new Map<string, Snapshot>();
    let name = entry.revisions[0].name;
    function fail(reason: string): never {
      throw new InputError(`${name} — ${reason}.`);
    }
    function claim(id: string) {
      if (ids.has(id)) fail(`Duplicate identity or revision ${id}`);
      ids.set(id, entry.id);
    }
    claim(entry.id);
    for (const r of entry.revisions) {
      name = r.name;
      if (r.id !== entry.id) fail("Inconsistent identity");
      const parent = r.parentId ? seen.get(r.parentId) : undefined;
      if (r.parentId ? !parent : seen.size > 0) fail("Invalid revision parent");
      claim(r.revisionId);
      seen.set(r.revisionId, r);
      const previous = parent?.images ?? emptyImages();
      const images = r.images;
      if (
        images.defaultId &&
        !images.items.some((i) => i.id === images.defaultId && !i.removed)
      )
        fail("Missing or removed default image");
      if (images.revisionId === previous.revisionId) {
        if (!isDeepStrictEqual(images, previous))
          fail("Changed immutable image collection");
      } else {
        if (
          !images.revisionId ||
          images.parentId !== previous.revisionId ||
          !images.items.length
        )
          fail("Missing image collection parent or items");
        claim(images.revisionId);
        const prior = new Map(previous.items.map((i) => [i.id, i]));
        const unique = new Set<string>();
        for (const item of images.items) {
          if (unique.has(item.id)) fail("Duplicate image");
          unique.add(item.id);
          const old = prior.get(item.id);
          if (!old) claim(item.id);
          prior.delete(item.id);
          const versions = old?.versions ?? [];
          if (
            !isDeepStrictEqual(
              item.versions.slice(0, versions.length),
              versions,
            ) ||
            item.versions.length > versions.length + 1
          )
            fail("Inconsistent image history");
          const latest = item.versions[item.versions.length - 1];
          if (latest.description !== item.description)
            fail("Inconsistent image description");
          if (item.versions.length !== versions.length) {
            if (latest.parentId !== (versions.at(-1)?.revisionId ?? null))
              fail("Invalid image parent");
            claim(latest.revisionId);
          } else if (old?.removed !== item.removed)
            fail("Missing removal revision");
        }
        if (prior.size) fail("Missing image history");
      }
      const voice = "voice" in r ? r.voice : undefined;
      const old = parent && "voice" in parent ? parent.voice : undefined;
      if (voice?.revisionId === old?.revisionId) {
        if (!isDeepStrictEqual(voice, old)) fail("Changed immutable voice");
      } else {
        if (
          !voice ||
          voice.parentId !== (old?.revisionId ?? null) ||
          (old && voice.id !== old.id) ||
          (!voice.recording && !old?.recording)
        )
          fail("Invalid voice history");
        if (!old) claim(voice.id);
        claim(voice.revisionId);
      }
    }
    if (!seen.has(entry.currentRevisionId)) fail("Missing current revision");
  }
  return ids;
}

async function decode(media: Original, data: Uint8Array) {
  const audio = media.duration !== undefined;
  const format = audio
    ? recordingFormat(media.filename)
    : media.mediaType === "image/png"
      ? "png"
      : "jpeg";
  const file = join(tmpdir(), `filmmaker-${randomUUID()}.${format}`);
  await writeFile(file, data, { flag: "wx" });
  try {
    if (audio) {
      if (
        data.length > maxVoiceMiB * 1024 * 1024 ||
        (await decodeRecording(file, format)) !== media.duration
      )
        throw new InputError("Invalid recording size or duration.");
    } else {
      const { stderr } = await promisify(execFile)(
        "ffmpeg",
        [
          "-nostdin",
          "-v",
          "error",
          "-xerror",
          "-err_detect",
          "explode",
          "-protocol_whitelist",
          "file",
          "-max_pixels",
          "64000000",
          "-f",
          format === "png" ? "png_pipe" : "jpeg_pipe",
          "-i",
          file,
          "-frames:v",
          "1",
          "-abort_on",
          "empty_output",
          "-f",
          "null",
          "-",
        ],
        { timeout: 60000, windowsHide: true },
      );
      if (stderr) throw new InputError("Invalid image.");
    }
  } finally {
    await rm(file, { force: true });
  }
}

export async function validateManifest(
  raw: Uint8Array,
  files: Map<string, Uint8Array>,
) {
  const { entries } = parse(raw);
  const owners = validateHistory(entries);
  const originals = new Map<string, { name: string; media: Original }>();
  function check(name: string, m: Original) {
    const prior = originals.get(m.sha256)?.media;
    if (
      prior &&
      (prior.mediaType !== m.mediaType ||
        prior.size !== m.size ||
        prior.duration !== m.duration)
    )
      throw new InputError(`${name} — inconsistent ${m.filename}`);
    if (
      m.duration !== undefined &&
      (recordingFormat(m.filename) === "wav") !== (m.mediaType === "audio/wav")
    )
      throw new InputError(
        `${name} — inconsistent audio type for ${m.filename}`,
      );
    originals.set(m.sha256, { name, media: m });
  }
  for (const entry of entries) {
    for (const revision of entry.revisions) {
      for (const item of revision.images.items)
        for (const v of item.versions) check(revision.name, v.media);
      if ("voice" in revision && revision.voice?.recording)
        check(revision.name, revision.voice.recording);
    }
  }
  const media = [];
  for (const { name, media: m } of originals.values()) {
    const path = `media/${m.sha256}`;
    const data = files.get(path);
    if (!data) throw new InputError(`${name} — missing ${m.filename}`);
    if (
      m.size !== data.length ||
      createHash("sha256").update(data).digest("hex") !== m.sha256
    )
      throw new InputError(
        `${name} — checksum or size mismatch for ${m.filename}`,
      );
    try {
      await decode(m, data);
    } catch (e) {
      throw new InputError(
        name +
          " — " +
          m.filename +
          " — " +
          (e instanceof InputError
            ? e.message
            : "Could not decode image with FFmpeg."),
      );
    }
    files.delete(path);
    media.push({ ...m, data });
  }
  if (files.size)
    throw new InputError(
      `Unreferenced media in ZIP — ${files.keys().next().value}`,
    );
  return { entries, media, owners };
}
