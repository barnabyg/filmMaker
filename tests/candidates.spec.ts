import { expect } from "@playwright/test";
import { test, beats, plan, rider, station } from "./planning-fixture.ts";

test("retry links repeated people and places to film candidates", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const outline = beats.map((b) => ({ ...b, pictures: [rider, station] }));
  studio.reply = (req) => plan(req, outline);
  studio.generator.faults.rejectSetting = true;
  await button("Plan from a brief").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits down.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Setting generation failed/ }),
  ).toBeVisible();
  studio.generator.faults.rejectSetting = false;
  await button("Plan timed beats").click();
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  expect(studio.generator.submissions).toHaveLength(2);
  await studio.restart();
  await button("Create").click();
  await expect(page.getByLabel("Preferred view for Station")).toHaveCount(1);
  await button("Cast").click();
  await expect(button("Edit Cyclist")).toHaveCount(1);
  await expect(button("Add Cyclist to Cast")).toHaveCount(0);
  await expect(button("Save Cyclist to library")).toBeVisible();
  await button("Save Cyclist to library").click();
  await expect(button("Save Cyclist to library")).toHaveCount(0);
  await button("Close Cast").click();
  await button("Save Station to library").click();
  await expect(button("Save Station to library")).toHaveCount(0);
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 2",
  );
  await studio.restart();
  await button("Storyboard").click();
  await expect(
    page.getByText("Character · Cyclist", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Setting · Station", { exact: true }),
  ).toBeVisible();
  await page.goto(new URL("/", page.url()).href);
  await page.getByLabel("Project name").fill("Departure");
  await page.getByLabel("Full H3 takes").uncheck();
  await button("Create project").click();
  await button("Choose settings").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Station/ })
    .click();
  await button("Add 1 setting").click();
  await expect(page.getByLabel("Preferred view for Station")).toBeVisible();
  await button("Cast").click();
  await button("Add Cyclist to Cast").click();
  await expect(button("Edit Cyclist")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("1 portrait");
  await button("Close Cast").click();
  await page.getByLabel("Scenario").fill("The cyclist leaves the station.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await expect(page.getByLabel("Show Cyclist")).toBeChecked();
  await expect(
    page.getByLabel("Shot Setting", { exact: true }).locator("option:checked"),
  ).toContainText("Station");
  expect(studio.generator.submissions).toHaveLength(2);
});
