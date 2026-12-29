import { retryTransfer, httpFailure } from "./retry.ts";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { db } from "./store.ts";
import { voicePath } from "./voices.ts";
import type { VoiceReference } from "../shared/voice-reference.ts";
import { imagePath } from "./assets.ts";
import type { ImageAsset } from "../shared/opening.ts";
db.exec(
  "CREATE TABLE IF NOT EXISTS uploaded_images(backend TEXT NOT NULL,sha256 TEXT NOT NULL,name TEXT NOT NULL,subfolder TEXT NOT NULL,PRIMARY KEY(backend,sha256))",
);
function imageName(name: string, subfolder: string) {
  return subfolder ? `${subfolder}/${name}` : name;
}
export async function transferAsset(
  backend: string,
  projectId: string,
  asset: ImageAsset | VoiceReference,
  onResponse: () => void,
): Promise<string> {
  return retryTransfer(async () => {
    const instance = new URL(backend).href;
    const prior = db
      .prepare(
        "SELECT name,subfolder FROM uploaded_images WHERE backend=? AND sha256=?",
      )
      .get(instance, asset.sha256);
    if (prior) {
      const url = new URL("/view", instance);
      const name = String(prior.name),
        subfolder = String(prior.subfolder);
      url.search = new URLSearchParams({
        filename: name,
        subfolder,
        type: "input",
      }).toString();
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      onResponse();
      if (
        res.ok &&
        createHash("sha256")
          .update(Buffer.from(await res.arrayBuffer()))
          .digest("hex") === asset.sha256
      )
        return imageName(name, subfolder);
      if (!res.ok && res.status !== 404)
        throw httpFailure(
          res.status,
          `Could not verify ComfyUI input (${res.status})`,
        );
    }
    const bytes = await readFile(
      "duration" in asset
        ? voicePath(projectId, asset)
        : imagePath(projectId, asset),
    );
    if (createHash("sha256").update(bytes).digest("hex") !== asset.sha256)
      throw Error("The project asset no longer matches the imported version");
    const form = new FormData();
    form.set(
      "image",
      new Blob([new Uint8Array(bytes)], { type: asset.mime }),
      asset.sha256 +
        {
          "image/png": ".png",
          "image/jpeg": ".jpg",
          "audio/wav": ".wav",
          "audio/mpeg": ".mp3",
        }[asset.mime],
    );
    form.set("subfolder", "filmMaker");
    form.set("type", "input");
    const res = await fetch(new URL("/upload/image", instance), {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(120000),
    });
    onResponse();
    if (!res.ok)
      throw httpFailure(
        res.status,
        "ComfyUI asset upload failed (" +
          res.status +
          "): " +
          (await res.text()).slice(0, 500),
      );
    const { name, subfolder, type } = await res.json();
    if (
      typeof name !== "string" ||
      !name ||
      typeof subfolder !== "string" ||
      type !== "input"
    )
      throw Error("ComfyUI returned an invalid input asset location");
    db.prepare(
      "INSERT OR REPLACE INTO uploaded_images(backend,sha256,name,subfolder) VALUES(?,?,?,?)",
    ).run(instance, asset.sha256, name, subfolder);
    return imageName(name, subfolder);
  });
}
