import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type {
  KoboldSettings,
  KoboldConfiguration,
} from "../shared/configuration.ts";
import { settings, present, saveSetting } from "./configuration.ts";
import { qwen } from "./workstation.ts";
import { backend } from "./generator.ts";
import { InputError } from "./http.ts";

const file = path.join(path.dirname(settings), "kobold.json");
export const modelName = "Qwen4-35B-A3B-Uncensored-Q4_K_M";
const port = Number(process.env.KOBOLDCPP_PORT ?? qwen.port);
const limitation =
  process.platform !== "win32"
    ? "Automatic Qwen4 requires Windows."
    : backend !== "http://127.0.0.1:8189"
      ? "Automatic Qwen4 requires ComfyUI at 127.0.0.1:8189."
      : process.env.FILMMAKER_MANAGE_QWEN === "0"
        ? "FILMMAKER_MANAGE_QWEN=0 disables automatic Qwen4."
        : "";

function parse(value: Record<string, unknown>): KoboldSettings {
  const { port, manage, directory, preset } = value;
  if (
    typeof port !== "number" ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    throw new InputError("Enter a KoboldCpp port between 1 and 65535.");
  if (
    typeof manage !== "boolean" ||
    typeof directory !== "string" ||
    typeof preset !== "string"
  )
    throw new InputError("Enter the KoboldCpp settings.");
  const folder = directory.trim().replace(/^"(.*)"$/, "$1");
  if (
    manage &&
    (!path.isAbsolute(folder) ||
      (process.platform === "win32" && !/^[a-z]:[\\/]/i.test(folder)) ||
      /\p{Cc}/u.test(folder))
  )
    throw new InputError(
      "Enter an absolute KoboldCpp folder on a local drive.",
    );
  if (manage && !/^[\w][\w .-]*\.kcpps$/i.test(preset.trim()))
    throw new InputError(
      "Enter a .kcpps filename inside the KoboldCpp folder.",
    );
  return { directory: folder, preset: preset.trim(), port, manage };
}

function initial(): KoboldSettings {
  try {
    return parse(JSON.parse(readFileSync(file, "utf8")));
  } catch (error) {
    const detected = [
      qwen,
      { directory: "D:/kobold", preset: "qwen4-35B-A3B.kcpps" },
    ].find(
      ({ directory, preset }) =>
        existsSync(path.join(directory, preset)) &&
        existsSync(path.join(directory, "koboldcpp.exe")),
    );
    const { directory, preset } = detected ?? qwen;
    return {
      directory,
      preset,
      port,
      manage:
        (error as NodeJS.ErrnoException).code === "ENOENT" &&
        !limitation &&
        port === qwen.port &&
        !!detected,
    };
  }
}

// Keep one endpoint and process identity throughout plans and render batches.
export const kobold = initial();
export const localOrigin = `http://127.0.0.1:${kobold.port}`;
export const managedQwen = kobold.manage && !limitation;
let saved = kobold;

export async function readPreset({ directory, preset, port }: KoboldSettings) {
  if (!(await present(path.join(directory, "koboldcpp.exe"))))
    throw new InputError("Cannot find koboldcpp.exe in that folder.");
  let config: Record<string, unknown>;
  try {
    config = JSON.parse(
      (await readFile(path.join(directory, preset), "utf8")).replace(
        /^\uFEFF/,
        "",
      ),
    );
  } catch {
    throw new InputError(
      "Cannot read the KoboldCpp preset. Check the filename and JSON.",
    );
  }
  const model = path.join(directory, `${modelName}.gguf`);
  if (Number(config?.port) !== port)
    throw new InputError("The preset port must match the KoboldCpp port.");
  if (
    typeof config.model_param !== "string" ||
    !path.isAbsolute(config.model_param) ||
    path.normalize(config.model_param) !== path.normalize(model) ||
    !(await present(model))
  )
    throw new InputError(
      `The preset must point to ${model}. Check that the file exists.`,
    );
  return config;
}

export async function koboldConfiguration(
  update?: Record<string, unknown>,
): Promise<KoboldConfiguration> {
  if (update) {
    const next = parse(update);
    if (next.manage) await readPreset(next);
    await saveSetting(file, JSON.stringify(next));
    saved = next;
  }
  return {
    settings: saved,
    restart: JSON.stringify(saved) !== JSON.stringify(kobold),
    limitation,
  };
}
