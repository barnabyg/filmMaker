import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { startGenerator } from "./generator.ts";
import { openStandaloneTestRender, startStudio } from "./studio.ts";
test("a filmmaker can create a project and return to it", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Signal box");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(
      page.getByRole("heading", { name: "Signal box" }),
    ).toBeVisible();
    await page.goto(studio.url);
    await page.getByRole("link", { name: "Signal box" }).click();
    await expect(page.getByLabel("Project workflow")).toHaveValue(
      "h3-ref2va@1",
    );
    await page.getByRole("button", { name: "Add first shot" }).click();
    await expect(
      page.getByLabel("Cut duration (seconds)", { exact: true }),
    ).toHaveValue("4");
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await expect(
      page.getByLabel("Planned workflow").locator("option:checked"),
    ).toHaveText("Inherit · MiniMax H3 · Ref2VA");
    await openStandaloneTestRender(page);
    await expect(page.getByLabel("Shot prompt")).toBeVisible();
  } finally {
    await studio.stop();
  }
});

test("deletion protects running jobs and removes only the confirmed project", async ({
  page,
}, info) => {
  const library = info.outputPath("library");
  const generator = await startGenerator(info.outputPath("backend"));
  generator.faults.holdMedia = true;
  let studio = await startStudio(library, generator.url);
  try {
    const projects = `${studio.url}/api/projects`;
    const kept = await (
      await page.request.post(projects, { data: { name: "Keep" } })
    ).json();
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Outtakes");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    await page.getByLabel("Render prompt", { exact: true }).fill("Red light");
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    const id = new URL(page.url()).searchParams.get("project");
    const endpoint = `${projects}/${id}`;
    await page.getByRole("button", { name: "Generate film" }).click();
    await expect
      .poll(() => generator.mediaRequests, { timeout: 30000 })
      .toBeGreaterThan(0);
    await page.goto(studio.url);
    const remove = page.getByRole("button", {
      name: "Delete project Outtakes",
    });
    page.once("dialog", (dialog) => dialog.accept());
    await remove.click();
    await expect(page.getByRole("alert")).toContainText("busy");
    generator.release();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`${endpoint}/films`)).json()).latest
            .status,
        { timeout: 30000 },
      )
      .toBe("ready");
    expect(existsSync(`${library}/${id}`)).toBe(true);
    const { current } = await (
      await page.request.get(`${endpoint}/films`)
    ).json();
    const draft = `filmMaker.storyboard.draft:${id}:tab`;
    await page.evaluate((key) => localStorage.setItem(key, "draft"), draft);
    page.once("dialog", (dialog) => dialog.dismiss());
    await remove.click();
    await expect(remove).toBeVisible();
    page.once("dialog", async (dialog) => {
      expect(dialog.message()).toContain("Outtakes");
      await dialog.accept();
    });
    await remove.click();
    await expect(remove).toHaveCount(0);
    expect(
      await page.evaluate((key) => localStorage.getItem(key), draft),
    ).toBeNull();
    expect(existsSync(`${library}/${id}`)).toBe(false);
    expect(
      (
        await page.request.post(`${endpoint}/delete`, { data: { id } })
      ).status(),
    ).toBe(404);
    const other = `${projects}/${kept.id}`;
    await expect(
      await page.request.post(`${other}/storyboard`, {
        data: { ...current.board, revision: 0 },
      }),
    ).toBeOK();
    const next = await page.request.post(`${other}/films`, {
      data: { revision: 1 },
    });
    await expect(next).toBeOK();
    expect((await next.json()).latest.id).toBeGreaterThan(current.id);
    await studio.stop();
    studio = await startStudio(library, generator.url);
    await page.goto(studio.url);
    await expect(page.getByRole("link", { name: "Keep" })).toHaveAttribute(
      "href",
      `?project=${kept.id}`,
    );
    await expect(remove).toHaveCount(0);
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
  }
});
