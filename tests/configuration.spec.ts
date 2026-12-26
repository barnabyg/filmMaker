import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { startStudio } from "./studio.ts";
import { existsSync, statSync } from "node:fs";

test("a new studio prefers the workstation installations and keeps older Windows defaults usable", async ({
  request,
}, info) => {
  const installed = (folder: string, files: string[]) =>
    files.every((name) => {
      const file = path.join(folder, name);
      return existsSync(file) && statSync(file).size > 0;
    });
  const portable =
    [
      "C:/ai/ComfyUI_windows_portable",
      "D:/ComfyUI_windows_portable_filmMaker",
    ].find((folder) =>
      installed(folder, ["ComfyUI/main.py", "python_embeded/python.exe"]),
    ) ?? "";
  const directory =
    ["C:/ai/kobold", "D:/kobold"].find((folder) =>
      installed(folder, ["koboldcpp.exe", "qwen4-35b-a3b.kcpps"]),
    ) ?? "C:/ai/kobold";
  const studio = await startStudio(info.outputPath("library"));
  try {
    const api = `${studio.url}/api/configuration`;
    expect((await (await request.get(api)).json()).portable).toBe(portable);
    expect(
      (await (await request.get(`${api}/kobold`)).json()).settings.directory,
    ).toBe(directory);
  } finally {
    await studio.stop();
  }
});

test("configure a portable install offline, repair missing models and reopen", async ({
  page,
}, info) => {
  const folder = info.outputPath("Portable ComfyUI");
  const start = () =>
    startStudio(info.outputPath("library"), undefined, {
      LOCALAPPDATA: info.outputPath("settings"),
    });
  async function put(relative: string, content = "fixture") {
    const file = path.join(folder, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  await put("ComfyUI/main.py");
  let studio = await start();
  try {
    await page.goto(studio.url);
    await page.getByRole("link", { name: "Configuration" }).click();
    const input = page.getByLabel("ComfyUI portable folder");
    await input.fill(folder);
    const save = page.getByRole("button", { name: "Save and check models" });
    await save.click();
    await expect(page.getByRole("alert")).toContainText(
      "python_embeded/python.exe",
    );
    await put("python_embeded/python.exe");
    const vae = "ComfyUI/models/vae/wan_2.1_vae.safetensors";
    await put(vae, "");
    await save.click();
    await expect(
      page.getByText("0 of 12 present", { exact: false }),
    ).toBeVisible();
    const paths = await page
      .getByRole("listitem")
      .locator("code")
      .allTextContents();
    expect(paths).toContain("vae/wan_2.1_vae.safetensors");
    expect(paths).toContain("vae/minimax_h3_audio_vae_fp32.safetensors");
    await Promise.all(paths.map((file) => put(`ComfyUI/models/${file}`)));
    await page.getByRole("button", { name: "Check again" }).click();
    await expect(page.getByText("12 of 12 present")).toBeVisible();
    await input.fill("relative");
    await save.click();
    await expect(page.getByRole("alert")).toContainText("absolute path");
  } finally {
    await studio.stop();
  }
  studio = await start();
  try {
    await page.goto(`${studio.url}/configuration`);
    await expect(page.getByLabel("ComfyUI portable folder")).toHaveValue(
      folder,
    );
    await expect(page.getByText("12 of 12 present")).toBeVisible();
  } finally {
    await studio.stop();
  }
});

test("validate and persist a managed KoboldCpp installation without launching it", async ({
  page,
}, info) => {
  const folder = info.outputPath("Local models");
  const preset = "My Qwen.kcpps";
  const model = path.join(folder, "Qwen4-35B-A3B-Uncensored-Q4_K_M.gguf");
  await mkdir(folder, { recursive: true });
  const start = () => startStudio(info.outputPath("library"));
  let studio = await start();
  try {
    await page.goto(`${studio.url}/configuration`);
    const mode = page.getByLabel("Startup");
    await mode.selectOption("auto");
    const directory = page.getByLabel("KoboldCpp folder");
    await directory.fill(folder);
    const filename = page.getByLabel("Preset filename");
    await filename.fill("../bad.kcpps");
    const save = page.getByRole("button", { name: "Save KoboldCpp settings" });
    const error = page.getByRole("alert");
    await save.click();
    await expect(error).toContainText("filename");
    await filename.fill(preset);
    await save.click();
    await expect(error).toContainText("koboldcpp.exe");
    await writeFile(path.join(folder, "koboldcpp.exe"), "fixture");
    await writeFile(
      path.join(folder, preset),
      JSON.stringify({ port: 5010, model_param: model }),
    );
    await save.click();
    await expect(error).toContainText("preset port");
    await page.getByLabel("KoboldCpp port").fill("5010");
    await save.click();
    await expect(error).toContainText(".gguf");
    await writeFile(model, "fixture");
    await save.click();
    await expect(page.getByText(/Restart the studio/)).toBeVisible();
    await studio.stop();
    studio = await start();
    await page.goto(`${studio.url}/configuration`);
    await expect(mode).toHaveValue("auto");
    await expect(directory).toHaveValue(folder);
    await expect(filename).toHaveValue(preset);
    await expect(page.getByText(/Restart the studio/)).toHaveCount(0);
    await expect(page.getByText(/Automatic Qwen4 requires/)).toBeVisible();
  } finally {
    await studio.stop();
  }
});
