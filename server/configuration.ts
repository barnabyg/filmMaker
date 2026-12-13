import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import type { Configuration } from "../shared/configuration.ts";
import { InputError } from "./http.ts";
import text from "../profiles/wan-text-v1.json" with { type: "json" };
import opening from "../profiles/wan-opening-v1.json" with { type: "json" };
import still from "../profiles/wan-opening-still-v1.json" with { type: "json" };
import h3 from "../profiles/h3-ref2va-v1.json" with { type: "json" };

const settings = path.join(
  process.env.LOCALAPPDATA || homedir(),
  "filmMaker",
  "portable.txt",
);
const folders: Record<string, string> = {
  unet_name: "diffusion_models",
  clip_name: "text_encoders",
  vae_name: "vae",
  lora_name: "loras",
};
const files = new Set<string>();
for (const graph of [text, opening, still, h3]) {
  for (const node of Object.values(graph)) {
    for (const [field, name] of Object.entries(node.inputs)) {
      if (folders[field] && typeof name === "string")
        files.add(`${folders[field]}/${name}`);
    }
  }
}

async function present(file: string) {
  try {
    const info = await stat(file);
    return info.isFile() && info.size > 0;
  } catch {
    return false;
  }
}

async function inspect(portable: string): Promise<Configuration> {
  const result: Configuration = { portable, problem: "", models: [] };
  if (!portable) return result;
  if (
    !path.isAbsolute(portable) ||
    (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(portable)) ||
    /\p{Cc}/u.test(portable)
  ) {
    result.problem = "Enter an absolute path on a local drive.";
    return result;
  }
  for (const file of ["ComfyUI/main.py", "python_embeded/python.exe"]) {
    if (!(await present(path.join(portable, file)))) {
      result.problem =
        "Cannot find " +
        file +
        ". Choose the portable folder containing ComfyUI and python_embeded.";
      return result;
    }
  }
  result.models = await Promise.all(
    [...files].sort().map(async (file) => ({
      file,
      present: await present(path.join(portable, "ComfyUI/models", file)),
    })),
  );
  return result;
}

export async function configuration() {
  try {
    return await inspect(await readFile(settings, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const initial = await inspect("D:/ComfyUI_windows_portable_filmMaker");
    return initial.problem ? inspect("") : initial;
  }
}

export async function saveConfiguration(value: unknown) {
  if (typeof value !== "string" || !value.trim())
    throw new InputError("Enter a portable folder.");
  const result = await inspect(value.trim().replace(/^"(.*)"$/, "$1"));
  if (result.problem || !result.portable)
    throw new InputError(result.problem || "Enter a portable folder.");
  await mkdir(path.dirname(settings), { recursive: true });
  const temporary = `${settings}.${randomUUID()}`;
  await writeFile(temporary, result.portable);
  await rename(temporary, settings);
  return result;
}

if (import.meta.main) {
  const current = await configuration();
  if (current.portable && !current.problem) console.log(current.portable);
}
