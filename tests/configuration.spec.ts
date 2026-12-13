import { expect, test } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { startStudio } from "./studio.ts";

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
