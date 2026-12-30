import { expect } from "@playwright/test";
import { test } from "./planning-fixture.ts";

test("production images support opening frames and guidance while people and places use Cast and Settings", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Create").click();
  expect(studio.generator.submissions).toHaveLength(0);
  await expect(button("References")).toHaveCount(0);
  await expect(button("Add setting")).toHaveCount(0);
  await button("Film images").click();
  const dialog = page.getByRole("dialog", { name: "Film images" });
  await dialog
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/approach.jpg");
  await expect(
    dialog.getByLabel("Reference category").locator("option"),
  ).toHaveText(["Opening image", "Prop", "Costume", "Style"]);
  await expect(button("Create cast member")).toHaveCount(0);
  await expect(button("Create an image")).toHaveCount(0);
  await button("Close images").click();
  const project = new URL(page.url()).searchParams.get("project");
  const result = await page.request.post(
    new URL(`/api/projects/${project}/storyboard/references`, page.url()).href,
    { data: { role: "Character", prompt: "An unlinked portrait" } },
  );
  expect(result.ok()).toBe(false);
  expect(studio.generator.submissions).toHaveLength(0);
  await expect(button("New Setting")).toBeVisible();
  await button("Cast").click();
  await expect(button("New Character")).toBeVisible();
});
