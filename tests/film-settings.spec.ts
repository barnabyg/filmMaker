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
    await expect(button("New setting")).toBeVisible();
    await button("New setting").click();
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
      await expect(button("Choose settings")).toBeVisible();
      await button("Choose settings").click();
      await station.click();
      await button("Add 1 setting").click();
      await expect(preference).toBeVisible();
      await page.reload();
      await button("Discard draft").click();
      await expect(page.getByText(/Film images ·/)).toContainText("0 of 0");
      await button("Choose settings").click();
      await station.click();
      await button("Add 1 setting").click();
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
    await page.goto(`${studio.url}/settings`);
    await station.click();
    for (const name of films)
      await expect(page.getByRole("link", { name })).toBeVisible();
    await expect(button("Delete Setting")).toBeDisabled();
    await expect(button("Retire Setting")).toBeEnabled();
    const url = `${studio.url}/api/settings`;
    const entries = await (await page.request.get(url)).json();
    const current = entries.find(
      (entry: { name: string }) => entry.name === "Station",
    );
    const blocked = await page.request.post(`${url}/${current.id}/delete`, {
      data: current,
    });
    expect(blocked.status()).toBe(400);
    expect(await blocked.text()).toContain("A saved film uses this Setting");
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
    await page.getByRole("button", { name: "Choose settings" }).click();
    await expect(page.getByRole("button", { name: /Pier/ })).toBeVisible();
  } finally {
    await studio.stop();
  }
});

test("select studio cast and places without losing a draft", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    await page.goto(studio.url);
    for (const name of ["Mara", "Ellis", "Station"]) {
      const kind = name === "Station" ? "Setting" : "Character";
      await page.getByRole("link", { name: `${kind}s`, exact: true }).click();
      await button(`New ${kind}`).click();
      await page.getByLabel(`${kind} name`).fill(name);
      await button(`Save ${kind}`).click();
      await expect(
        page.getByRole("button", { name: new RegExp(name) }),
      ).toBeVisible();
    }
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Arrival");
    await button("Create project").click();
    const scenario = page.getByLabel("Scenario");
    await scenario.fill("Mara meets Ellis at the station.");
    const dialog = page.getByRole("dialog");
    await button("Choose characters").click();
    for (const name of ["Mara", "Ellis"])
      await dialog.getByRole("button", { name: new RegExp(name) }).click();
    await button("Add 2 characters").click();
    await button("Choose settings").click();
    await dialog.getByRole("button", { name: /Station/ }).click();
    await button("Add 1 setting").click();
    const summary = page.getByText(
      /2 cast members · 1 setting · 0 additional images/,
    );
    await expect(summary).toBeVisible();
    for (const name of ["Characters", "Settings"]) {
      await button(name).click();
      await expect(
        dialog.getByRole("heading", { name, exact: true }),
      ).toBeVisible();
      await button("← Return to Arrival").click();
      await expect(scenario).toHaveValue("Mara meets Ellis at the station.");
    }
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await page.reload();
    await button("Create").click();
    await expect(summary).toBeVisible();
    await button("Storyboard").click();
    await button("Cast & settings").click();
    await expect(dialog.getByText("Mara", { exact: true })).toBeVisible();
    await button("Return to storyboard").click();
    await button("Characters").click();
    await dialog
      .getByRole("button", { name: "New Character", exact: true })
      .click();
    await dialog.getByLabel("Character name").fill("Guard");
    await button("Save Character").click();
    await button("Add to cast · Guard").click();
    await expect(button("In cast · Guard")).toBeDisabled();
    await button("← Return to Arrival").click();
    await expect(button("Storyboard")).toHaveAttribute("aria-current", "step");
    await button("Create").click();
    await expect(page.getByText(/3 cast members · 1 setting/)).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await button("Remove Guard from cast").click();
    await expect(summary).toBeVisible();
    await button("New character").click();
    await page.getByLabel("Character name").fill("Inspector");
    await button("Save Character").click();
    await expect(dialog).toHaveCount(0);
    await page
      .getByRole("article")
      .filter({ hasText: "Inspector" })
      .getByRole("button", { name: "Edit for this film" })
      .click();
    await dialog.getByLabel("Name", { exact: true }).fill("Inspector Grey");
    await button("Apply changes").click();
    await expect(
      page.getByText("Inspector Grey", { exact: true }),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await button("Choose characters").click();
    await expect(dialog.getByRole("button", { name: /Guard/ })).toBeEnabled();
    await button("Cancel").click();
    await expect(page.getByLabel("Scenario")).toHaveValue(
      "Mara meets Ellis at the station.",
    );
  } finally {
    await studio.stop();
  }
});
