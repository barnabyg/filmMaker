import { readFileSync } from "node:fs";
import { startGenerator } from "./generator.ts";
import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

test("edit a place independently of Characters and retire it after restart", async ({
  page,
}, info) => {
  const library = info.outputPath("library");
  let studio = await startStudio(library);
  const button = (name: string) => page.getByRole("button", { name });
  try {
    await page.goto(studio.url);
    const settings = page.getByRole("link", { name: "Settings" });
    await expect(settings).toBeVisible();
    await settings.click();
    await button("New Setting").click();
    const name = page.getByLabel("Setting name");
    await name.fill("Station");
    await page.getByLabel("Layout").fill("Ticket office above the platform");
    await page.getByLabel("Distinguishing features").fill("Brass clock");
    await page.getByLabel("Notes").fill("Disused railway");
    await button("Save Setting").click();
    await button("Station").click();
    await name.fill("North station");
    await button("Save Setting").click();
    const station = button("North station");
    await expect(station).toBeVisible();
    await page.getByRole("link", { name: "Characters" }).click();
    await expect(button("New Character")).toBeEnabled();
    await expect(station).toHaveCount(0);
    await studio.stop();
    studio = await startStudio(library);
    await page.goto(`${studio.url}/settings`);
    await station.click();
    await expect(name).toHaveValue("North station");
    await expect(page.getByLabel("Layout")).toHaveValue(
      "Ticket office above the platform",
    );
    await expect(page.getByLabel("Distinguishing features")).toHaveValue(
      "Brass clock",
    );
    await expect(page.getByLabel("Notes")).toHaveValue("Disused railway");
    page.once("dialog", (dialog) => dialog.accept());
    await button("Retire Setting").click();
    await expect(page.getByText(/Create a Setting/)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/Create a Setting/)).toBeVisible();
    await expect(button("station")).toHaveCount(0);
  } finally {
    await studio.stop();
  }
});

test("one station keeps uploaded and generated views, defaults and original bytes", async ({
  page,
}, info) => {
  const library = info.outputPath("library");
  const generator = await startGenerator(info.outputPath("backend"));
  let studio = await startStudio(library, generator.url);
  const button = (name: string) => page.getByRole("button", { name });
  const station = button("West station");
  const office = "examples/cyclist/signal-box.jpg";
  const galleryBytes = async () => {
    const src = await station.locator("img").getAttribute("src");
    if (!src) throw new Error("Missing default view");
    return (await page.request.get(new URL(src, studio.url).href)).body();
  };
  try {
    await page.goto(`${studio.url}/settings`);
    await button("New Setting").click();
    await page.getByLabel("Setting name").fill("West station");
    const description = page.getByLabel("View description", { exact: true });
    await expect(description).toBeVisible();
    await expect(description).toHaveAccessibleDescription(
      /automatic video prompts/i,
    );
    const layout = page.getByLabel("Layout", { exact: true });
    const features = page.getByLabel("Distinguishing features", {
      exact: true,
    });
    await expect(layout).toHaveAccessibleDescription(/view generation/);
    await expect(features).toHaveAccessibleDescription(/view generation/);
    await expect(page.getByLabel("Notes")).toHaveAccessibleDescription(
      /storyboard planner/,
    );
    await layout.fill("Two tracks");
    await features.fill("Iron bridge");
    await page.getByLabel("Notes").fill("Planner reminder");
    await description.fill("Ticket office");
    await page.getByLabel("Upload view").setInputFiles(office);
    await expect(page.getByLabel("Default view 1")).toBeChecked();
    await description.fill("Platform");
    await page
      .getByRole("button", { name: "Generate view", exact: true })
      .click();
    await page.getByLabel("Default view 2").check();
    const first = JSON.stringify(generator.submissions[0]);
    expect(first).toContain("Platform");
    expect(first).toContain("Two tracks");
    expect(first).toContain("Iron bridge");
    expect(first).not.toContain("Planner reminder");
    await layout.fill("Three tracks");
    await features.fill("Brass clock");
    await button("Regenerate view 2").click();
    await expect(button("Regenerate view 2")).toBeEnabled();
    const second = JSON.stringify(generator.submissions[1]);
    expect(second).toContain("Platform");
    expect(second).toContain("Three tracks");
    expect(second).toContain("Brass clock");
    expect(second).not.toContain("Iron bridge");
    expect(second).not.toContain("Planner reminder");
    await button("Save Setting").click();
    await expect(station).toHaveCount(1);
    expect(generator.submissions).toHaveLength(2);
    const platform = await galleryBytes();
    expect(platform.subarray(1, 4).toString()).toBe("PNG");
    await studio.stop();
    studio = await startStudio(library);
    await page.goto(`${studio.url}/settings`);
    expect(await galleryBytes()).toEqual(platform);
    await station.click();
    await expect(page.getByLabel("Default view 2")).toBeChecked();
    await page.getByLabel("Default view 1").check();
    await button("Save Setting").click();
    expect((await galleryBytes()).equals(readFileSync(office))).toBe(true);
    await station.click();
    await expect(page.getByLabel("View 1 description")).toHaveValue(
      "Ticket office",
    );
    await expect(page.getByLabel("View 2 description")).toHaveValue("Platform");
    const replacement = "examples/cyclist/approach.jpg";
    await page.getByLabel("Replace view 1").setInputFiles(replacement);
    await button("Save Setting").click();
    expect((await galleryBytes()).equals(readFileSync(replacement))).toBe(true);
    await station.click();
    await expect(button("Remove view 1")).toBeDisabled();
    await page.getByLabel("Clear default").check();
    await button("Remove view 1").click();
    await button("Save Setting").click();
    await expect(station).toBeVisible();
    await expect(station.locator("img")).toHaveCount(0);
    await page.reload();
    await station.click();
    await button("Restore view 1").click();
    await button("Restore view 1 version 1").click();
    await page.getByLabel("Default view 1").check();
    await button("Save Setting").click();
    expect((await galleryBytes()).equals(readFileSync(office))).toBe(true);
    await station.click();
    await page.getByLabel("Default view 2").check();
    await button("Save Setting").click();
    expect(await galleryBytes()).toEqual(platform);
    const retained = await station.locator("img").getAttribute("src");
    await station.click();
    page.once("dialog", (dialog) => dialog.accept());
    await button("Retire Setting").click();
    await expect(page.getByText(/Create a Setting/)).toBeVisible();
    const archived = await page.request.get(
      new URL(String(retained), studio.url).href,
    );
    expect(await archived.body()).toEqual(platform);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
