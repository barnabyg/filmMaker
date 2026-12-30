import { expect, test } from "@playwright/test";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";
import { startStudio } from "./studio.ts";

test("inline Setting stays with the saved scenario", async ({ page }, info) => {
  const studio = await startStudio(info.outputPath("library"));
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Arrival");
    await button("Create project").click();
    await button("Create").click();
    const scenario = page.getByLabel("Scenario");
    await scenario.fill("A train arrives.");
    await expect(button("New Setting")).toBeVisible();
    await button("New Setting").click();
    await page.getByLabel("Setting name").fill("Station");
    await page.getByLabel("Layout").fill("Raised platform");
    await button("Save Setting").click();
    await expect(
      page.getByText("Raised platform", { exact: true }),
    ).toBeVisible();
    await expect(scenario).toHaveValue("A train arrives.");
    await button("Save storyboard").click();
    await expect(
      page.getByRole("status", { name: "Storyboard status" }),
    ).toHaveText(/Saved revision [1-9]/);
    await page.reload();
    await button("Create").click();
    await expect(
      page.getByText("Raised platform", { exact: true }),
    ).toBeVisible();
    await expect(scenario).toHaveValue("A train arrives.");
    await page.goto(`${studio.url}/settings`);
    await expect(page.getByRole("button", { name: /Station/ })).toBeVisible();
  } finally {
    await studio.stop();
  }
});

test("two films keep their preferred views and descriptions across library edits", async ({
  page,
}, info) => {
  const library = info.outputPath("library");
  let studio = await startStudio(library);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const station = page.getByRole("button", { name: /Station/ });
  const selection = page.getByRole("region", { name: "Film Settings" });
  const preference = selection.getByLabel("Preferred view for Station");
  try {
    await page.goto(`${studio.url}/settings`);
    await button("New Setting").click();
    await page.getByLabel("Setting name").fill("Forest");
    await button("Save Setting").click();
    await button("New Setting").click();
    await page.getByLabel("Setting name").fill("Station");
    await page.getByLabel("Layout").fill("Two tracks");
    for (const [description, file] of [
      ["Office", "signal-box"],
      ["Platform", "approach"],
    ]) {
      await page
        .getByLabel("View description", { exact: true })
        .fill(description);
      await page
        .getByLabel("Upload view")
        .setInputFiles(`examples/cyclist/${file}.jpg`);
      await expect(
        page.getByLabel(
          description === "Office"
            ? "View 1 description"
            : "View 2 description",
        ),
      ).toHaveValue(description);
    }
    await button("Save Setting").click();
    await expect(station).toBeVisible();
    const films = ["Arrival", "Departure"];
    for (const film of films) {
      await page.goto(studio.url);
      await page.getByLabel("Project name").fill(film);
      await button("Create project").click();
      await expect(button("Choose Setting")).toBeVisible();
      await button("Choose Setting").click();
      await station.click();
      await expect(preference).toBeVisible();
      await page.reload();
      await button("Discard draft").click();
      await expect(page.getByText(/Selected for planning/)).toContainText(
        "0 of 0",
      );
      await button("Choose Setting").click();
      await station.click();
      await expect(preference).toBeVisible();
      await expect(selection).not.toContainText("Forest");
      if (film === "Departure")
        await preference.selectOption({ label: "Platform" });
      await button("Save storyboard").click();
      await expect(
        page.getByRole("status", { name: "Storyboard status" }),
      ).toHaveText("Saved revision 1");
    }
    await page.goto(`${studio.url}/settings`);
    await station.click();
    await expect(page.getByLabel("Default view 1")).toBeChecked();
    await page.getByLabel("Layout").fill("New tracks");
    await page.getByLabel("Default view 2").check();
    await button("Save Setting").click();
    await expect(station).toBeVisible();
    await studio.stop();
    studio = await startStudio(library);
    for (const film of films) {
      await page.goto(studio.url);
      await page.getByRole("link", { name: film }).click();
      await button("Create").click();
      await expect(selection.getByText("Two tracks")).toBeVisible();
      await expect(
        selection.getByRole("img", {
          name: film === "Arrival" ? "Office" : "Platform",
        }),
      ).toBeVisible();
    }
  } finally {
    await studio.stop();
  }
});
test("unlink assigned Settings before removing them from a film", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const post = async (path: string, data: unknown) => {
      const response = await page.request.post(`${studio.url}/api/${path}`, {
        data,
      });
      expect(response.ok(), await response.text()).toBeTruthy();
      return response.json();
    };
    const { id } = await post("projects", { name: "Storm" });
    const setting = await post("settings", { name: "Pier" });
    const selection = await post(`projects/${id}/settings`, setting);
    const path = `projects/${id}/storyboard`;
    const shot = {
      ...blankShot(),
      prompt: "Rain falls.",
      settingId: selection.id,
    };
    const saved = await post(path, {
      ...blankStoryboard(),
      filmSettings: [selection],
      shots: [shot],
    });
    await page.goto(`${studio.url}?project=${id}`);
    const create = page.getByRole("button", { name: "Create", exact: true });
    await create.click();
    const remove = page.getByRole("button", { name: "Remove Pier from film" });
    await expect(remove).toBeDisabled();
    const rejected = await page.request.post(`${studio.url}/api/${path}`, {
      data: { ...saved, filmSettings: [] },
    });
    expect(rejected.status()).toBe(400);
    await post(path, { ...saved, shots: [] });
    await page.reload();
    await create.click();
    await remove.click();
    await page.getByRole("button", { name: "Save storyboard" }).click();
    await expect(
      page.getByRole("status", { name: "Storyboard status" }),
    ).toHaveText("Saved revision 3");
    await page.reload();
    await create.click();
    await expect(remove).toHaveCount(0);
    await page.getByRole("button", { name: "Choose Setting" }).click();
    await expect(page.getByRole("button", { name: /Pier/ })).toBeVisible();
  } finally {
    await studio.stop();
  }
});
