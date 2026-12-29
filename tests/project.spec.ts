import { migrateBrief, scenarioLines } from "../shared/dialogue.ts";
import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { startGenerator } from "./generator.ts";
import {
  openStandaloneTestRender,
  generateFilm,
  startStudio,
} from "./studio.ts";
test("a filmmaker can create a project and return to it", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Signal box");
    await page.getByLabel("Full H3 takes").uncheck();
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(
      page.getByRole("heading", { name: "Signal box" }),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await expect(button("Create")).toHaveAttribute("aria-current", "step");
    await expect(button("Build storyboard manually")).toBeInViewport({
      ratio: 1,
    });
    await button("Build storyboard manually").click();
    await expect(button("Add first shot")).toBeFocused();
    await page.goto(studio.url);
    await page.getByRole("link", { name: "Signal box" }).click();
    await button("Build storyboard manually").click();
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
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("Train approaches");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await openStandaloneTestRender(page);
    await expect(page.getByLabel("Shot prompt")).toBeVisible();
  } finally {
    await studio.stop();
  }
});

test("Create saves an unfinished brief before any shots", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Unfinished");
    await page.getByRole("button", { name: "Create project" }).click();
    await page
      .getByLabel("Scenario")
      .fill("Train arrives. A passenger asks “Where are we?”");
    await page.getByLabel("Target runtime").fill("20");
    await expect(page.getByText("Film format", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Visual style")).toBeHidden();
    await page.getByText("Planning options", { exact: true }).click();
    await page.getByLabel("Visual style").fill("Noir");
    await page.getByLabel("Planning workflow").selectOption("wan-text@1");
    await expect(
      page.getByRole("button", { name: "Plan timed beats" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await page.reload();
    await expect(page.getByRole("textbox", { name: "Scenario" })).toHaveValue(
      "Train arrives. A passenger asks “Where are we?”",
    );
    await expect(page.getByLabel("Target runtime")).toHaveValue("20");
    await page.getByText("Planning options", { exact: true }).click();
    await expect(page.getByLabel("Visual style")).toHaveValue("Noir");
    await expect(page.getByLabel("Planning workflow")).toHaveValue(
      "wan-text@1",
    );
    await page
      .getByRole("button", { name: "Build storyboard manually" })
      .click();
    await expect(page.getByLabel("Project workflow")).toHaveValue("wan-text@1");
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
    await page.getByLabel("Full H3 takes").uncheck();
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    await page.getByLabel("Render prompt", { exact: true }).fill("Red light");
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    const id = new URL(page.url()).searchParams.get("project");
    const endpoint = `${projects}/${id}`;
    await generateFilm(page);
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

test("old briefs keep repeated lines and speaker labels exactly once", () => {
  const brief = migrateBrief({
    scenario: "A courier says “Hello.”",
    dialogue: "Hello.\r\n\nWatchmaker [French]: Merci !",
  });
  expect(brief).toEqual({
    scenario:
      "A courier says “Hello.”\n“Hello.”\n[Watchmaker] [French]: “Merci !”",
  });
  expect(migrateBrief(brief)).toEqual(brief);
  expect(scenarioLines(brief)).toEqual([
    { line: 1, text: "Hello." },
    { line: 2, text: "Hello." },
    { line: 3, text: "Merci !", speaker: "Watchmaker", language: "French" },
  ]);
});
