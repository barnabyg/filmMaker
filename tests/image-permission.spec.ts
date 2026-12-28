import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { test, plan, rider, station, mockDraft } from "./planning-fixture.ts";

test("a legacy first cut retains the text workflow default without an image permission flag", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("Project workflow").selectOption("wan-text@1");
  await button("Create").click();
  await page.getByLabel("Scenario").fill("A cyclist approaches a station.");
  const permission = page.getByLabel("Allow automatic image generation");
  await expect(permission).not.toBeChecked();
  await page.route("**/films", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const data = route.request().postDataJSON();
    delete data.allowImageGeneration;
    await route.continue({ postData: JSON.stringify(data) });
  });
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await button("Render draft").click();
  await expect(button("Render")).toHaveAttribute("aria-current", "step");
  await page.reload();
  await button("Create").click();
  await expect(page.getByLabel("Scenario")).toHaveValue(
    "A cyclist approaches a station.",
  );
  await expect(permission).not.toBeChecked();
  expect(studio.generator.submissions).toHaveLength(0);
});

async function photographs(page: Page) {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Open library").click();
  for (const [file, card, category] of [
    ["rider", rider, "Character"],
    ["approach", station, "Location"],
  ] as const) {
    await page
      .getByLabel("Import reference")
      .setInputFiles(`examples/cyclist/${file}.jpg`);
    await expect(page.getByLabel("Reference name")).toHaveValue(`${file}.jpg`);
    await page.getByLabel("Reference name").fill(card.subject);
    await page.getByLabel("Reference category").selectOption(category);
    await page.getByLabel("Persistent details").fill(card.details);
  }
  await button("Close library").click();
  await button("Create").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits on a bench.");
  await page.getByLabel("Plan with Station").uncheck();
  return button;
}

test("first cut respects a deselected setting after restart and generates only the missing image on opt-in", async ({
  page,
  studio,
}) => {
  const button = await photographs(page);
  const permission = page.getByLabel("Allow automatic image generation");
  await expect(permission).not.toBeChecked();
  const catalogs: string[][] = [];
  studio.reply = (req) => {
    if (req.references) catalogs.push(req.references.map((r) => r.name));
    return plan(req);
  };
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  let delayed = false;
  await page.route("**/films", async (route) => {
    if (!delayed && route.request().method() === "POST") {
      delayed = true;
      await button("Review & export").click();
    }
    await route.continue();
  });
  await button("Render draft").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await expect(button("Review & export")).toHaveAttribute(
    "aria-current",
    "step",
  );
  await button("Render").click();
  const job = page.getByLabel("Film job", { exact: true });
  await expect(job).toContainText(/Setting.*Station.*generation is off/);
  expect(studio.generator.submissions).toHaveLength(0);
  expect(catalogs).toEqual([["Cyclist"]]);
  await studio.restart();
  await button("Create").click();
  await expect(page.getByLabel("Plan with Station")).not.toBeChecked();
  await expect(permission).not.toBeChecked();
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await button("Render draft").click();
  await expect(job).toContainText(/Setting.*Station.*generation is off/);
  expect(studio.generator.submissions).toHaveLength(0);
  await button("Create").click();
  await permission.check();
  const { generator } = studio;
  await mockDraft(generator);
  generator.outputOverrides.set(2, generator.outputOverrides.get(4) as Buffer);
  await button("Render draft").click();
  await expect(button("Review cut")).toBeVisible({ timeout: 60000 });
  expect(generator.submissions).toHaveLength(3);
  expect(generator.submissions[0]["5"].inputs.text).toContain(station.details);
  const first = generator.submissions[1];
  expect(generator.inputs.get(String(first["137"].inputs.image))).toEqual(
    await readFile("examples/cyclist/rider.jpg"),
  );
  const setting = generator.inputs.get(String(first["139"].inputs.image));
  expect(setting).toBeDefined();
  expect(setting).not.toEqual(await readFile("examples/cyclist/approach.jpg"));
  await button("Storyboard").click();
  const src = await page
    .getByRole("button", { name: "Choose setting for shot 1" })
    .locator("img")
    .getAttribute("src");
  if (!src) throw Error("Missing assigned setting");
  expect(setting).toEqual(
    await (await page.request.get(new URL(src, page.url()).href)).body(),
  );
});

test("an opt-out survives saving and stops a combined Wan opening graph", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("Project workflow").selectOption("wan-opening@1");
  await button("Create").click();
  const permission = page.getByLabel("Allow automatic image generation");
  await expect(permission).toBeChecked();
  await permission.uncheck();
  await button("Storyboard").click();
  await button("Add first shot").click();
  await page
    .getByLabel("Render prompt", { exact: true })
    .fill("The door opens.");
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await studio.restart();
  await button("Storyboard").click();
  await button("Check storyboard").click();
  await expect(page.getByLabel("Workflow check")).toContainText(
    /opening image.*generation is off/i,
  );
  expect(studio.generator.submissions).toHaveLength(0);
});

test("a timed prompt failure reuses the setting from its own batch on retry", async ({
  page,
  studio,
}) => {
  const button = await photographs(page);
  await page.getByLabel("Allow automatic image generation").check();
  await page.getByText("Planning options", { exact: true }).click();
  const catalogs: string[][] = [];
  let fail = true;
  studio.reply = (req) => {
    if (req.references) catalogs.push(req.references.map((card) => card.name));
    if (fail && req.stage === "expand") return { shots: [] };
    return plan(req);
  };
  await button("Plan timed beats").click();
  await expect(page.getByRole("alert")).toContainText("one per beat");
  expect(studio.generator.submissions).toHaveLength(1);
  fail = false;
  await button("Plan timed beats").click();
  await expect(page.getByLabel("Shot changes")).toContainText("Station");
  expect(studio.generator.submissions).toHaveLength(1);
  expect(catalogs[0]).toEqual(["Cyclist"]);
  expect(catalogs.at(-1)).toEqual(["Cyclist", "Station"]);
});

test("timed beats cannot generate around an excluded inherited setting", async ({
  page,
  studio,
}) => {
  const button = await photographs(page);
  await button("Storyboard").click();
  await page.getByLabel("Reference overrides").selectOption("custom");
  await page.getByLabel("Setting input").selectOption({ label: "Station" });
  await button("Create").click();
  await page.getByText("Planning options", { exact: true }).click();
  await button("Plan timed beats").click();
  await expect(page.getByRole("alert")).toContainText(/excluded.*Setting/);
  expect(studio.generator.submissions).toHaveLength(0);
  await page.getByLabel("Allow automatic image generation").check();
  await button("Plan timed beats").click();
  await expect(page.getByRole("alert")).toContainText(/excluded.*Setting/);
  expect(studio.generator.submissions).toHaveLength(0);
});
