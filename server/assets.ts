import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { ImageAsset } from "../shared/opening.ts";
import { db, library, projects } from "./store.ts";
import { InputError, json } from "./http.ts";
db.exec(
  "CREATE TABLE IF NOT EXISTS image_assets(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),record TEXT NOT NULL)",
);
export function imagePath(projectId: string, asset: ImageAsset) {
  return path.join(
    library,
    projectId,
    "images",
    asset.id + (asset.mime === "image/png" ? ".png" : ".jpg"),
  );
}
export function projectImages(projectId: string): ImageAsset[] {
  // A combined Wan opening uses its take ID. Extracted continuation frames
  // have independent IDs, so use the recorded binding for those takes only.
  // An ordinary opening image may be an imported photograph.
  return db
    .prepare(
      `SELECT a.record, a.id IN (
         SELECT id FROM takes WHERE project_id=?
         UNION
         SELECT json_extract(record,'$.openingImage.id')
         FROM takes WHERE project_id=?
           AND json_extract(record,'$.continuation.takeId') IS NOT NULL
       ) AS generatedForTake
       FROM image_assets a WHERE a.project_id=? ORDER BY a.rowid`,
    )
    .all(projectId, projectId, projectId)
    .map((row) => {
      const image: ImageAsset = JSON.parse(String(row.record));
      if (row.generatedForTake) image.generatedForTake = true;
      return image;
    });
}
export async function importImage(
  projectId: string,
  name: string,
  bytes: Buffer,
  generatedForTake?: string,
  generated?: ImageAsset["generated"],
  origin?: ImageAsset["origin"],
): Promise<ImageAsset> {
  // A restarted worker may have already imported this take's generated still.
  if (generatedForTake) {
    const existing = db
      .prepare("SELECT record FROM image_assets WHERE project_id=? AND id=?")
      .get(projectId, generatedForTake);
    if (existing) return JSON.parse(String(existing.record));
  }
  const mime = bytes
    .subarray(0, 8)
    .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    ? "image/png"
    : bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]))
      ? "image/jpeg"
      : undefined;
  if (!mime) throw new InputError("Choose a PNG or JPEG image");
  const asset: ImageAsset = {
    id: generatedForTake ?? randomUUID(),
    name,
    mime,
    generated,
    origin,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
  const file = imagePath(projectId, asset);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, bytes, { flag: generatedForTake ? "w" : "wx" });
  try {
    db.prepare(
      "INSERT INTO image_assets(id,project_id,record) VALUES(?,?,?)",
    ).run(asset.id, projectId, JSON.stringify(asset));
  } catch (error) {
    await rm(file, { force: true });
    throw error;
  }
  return asset;
}
export const imagesRoute = /^\/api\/projects\/([\w-]+)\/images(?:\/([\w-]+))?$/;
export async function serveImages(
  match: RegExpExecArray,
  url: URL,
  req: IncomingMessage,
  res: ServerResponse,
) {
  const [, projectId, imageId] = match;
  if (!projects().some((p) => p.id === projectId))
    return json(res, { error: "Project not found" }, 404);
  if (req.method === "GET") {
    const images = projectImages(projectId);
    if (!imageId) return json(res, images);
    const asset = images.find((a) => a.id === imageId);
    if (!asset) return json(res, { error: "Image not found" }, 404);
    const bytes = await readFile(imagePath(projectId, asset));
    res.writeHead(200, {
      "content-type": asset.mime,
      "x-content-type-options": "nosniff",
      "content-length": bytes.length,
    });
    res.end(bytes);
    return;
  }
  if (req.method === "POST" && !imageId) {
    const name = url.searchParams.get("name")?.trim();
    if (!name || name.length > 255)
      throw new InputError("Enter an image name (1–255 characters)");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 32 * 1024 * 1024) throw new InputError("Image exceeds 32 MiB");
      chunks.push(chunk);
    }
    return json(
      res,
      await importImage(projectId, name, Buffer.concat(chunks)),
      201,
    );
  }
  return json(res, { error: "Method not supported" }, 405);
}
