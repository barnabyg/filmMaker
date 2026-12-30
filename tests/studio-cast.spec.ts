import { recording } from "./recording.ts";
import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

test("creating a Character inside Cast preserves the scenario and adds one member", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Night shift");
    await button("Create project").click();
    const scenario = page.getByRole("textbox", {
      name: "Scenario",
      exact: true,
    });
    await scenario.fill("Shaw boards the train.");
    await button("Cast").click();
    await expect(button("New Character")).toBeVisible();
    await button("New Character").click();
    await page.getByLabel("Character name").fill("Discard");
    await button("Cancel").click();
    await button("New Character").click();
    await page.getByLabel("Character name").fill("Shaw");
    await button("Save Character").click();
    await expect(button("Edit Shaw")).toBeVisible();
    await button("Add Shaw to Cast").click();
    await expect(page.getByRole("alert")).toContainText("already in the Cast");
    await expect(button("Add member")).toBeDisabled();
    await button("Cancel").click();
    await expect(button("Edit Shaw")).toHaveCount(1);
    await button("Close Cast").click();
    await expect(scenario).toHaveValue("Shaw boards the train.");
    await page.goto(`${studio.url}/characters`);
    await expect(page.getByRole("button", { name: /Shaw/ })).toBeVisible();
    await expect(button("Discard")).toHaveCount(0);
  } finally {
    await studio.stop();
  }
});

test("two films keep independent portraits, voices and costume after editing their Character", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  const dialog = page.getByRole("dialog");
  const voice = recording("wav");
  try {
    await page.goto(`${studio.url}/characters`);
    await button("New Character").click();
    await field("Character name").fill("Shaw");
    await field("Fixed appearance").fill("Brown eyes");
    await field("Default costume").fill("Green coat");
    await field("Upload voice reference").setInputFiles(voice);
    await field("Portrait description").fill("Front");
    await field("Upload portrait").setInputFiles("examples/cast/alice.png");
    await expect(field("Default portrait 1")).toBeVisible();
    await field("Portrait description").fill("Right");
    await field("Upload portrait").setInputFiles(
      "examples/cast/alice-right.png",
    );
    await field("Default portrait 1").check();
    await button("Save Character").click();
    const shaw = page.getByRole("button", { name: /Shaw/ });
    await expect(shaw).toBeVisible();
    const films = [];
    for (const film of ["Day", "Night"]) {
      await page.goto(studio.url);
      await field("Project name").fill(film);
      await button("Create project").click();
      await button("Cast").click();
      films.push(page.url());
      await expect(button("Add Shaw to Cast")).toBeVisible();
      await button("Add Shaw to Cast").click();
      await button("Edit Shaw").click();
      if (film === "Night") {
        await dialog
          .getByRole("textbox", { name: "Default costume" })
          .fill("Gold cloak");
        await expect(button("Right")).toBeEnabled();
        await button("Right").click();
        await field("Voice number").fill("3");
        await button("Remove voice reference for Shaw").click();
      }
      await button("Apply changes").click();
      await button("Close Cast").click();
      await button("Film images").click();
      await expect(page.getByRole("dialog").getByRole("img")).toHaveCount(0);
      await button("Close images").click();
      await button("Save storyboard").click();
      await expect(page.getByLabel("Storyboard status")).toHaveText(
        "Saved revision 1",
      );
    }
    await page.goto(`${studio.url}/characters`);
    await shaw.click();
    await page
      .getByRole("textbox", { name: "Fixed appearance" })
      .fill("Dark eyes");
    await field("Default portrait 2").check();
    await button("Save Character").click();
    await expect(shaw).toBeVisible();
    for (const [i, url] of films.entries()) {
      await page.goto(url);
      await button("Cast").click();
      await button("Edit Shaw").click();
      await expect(
        dialog.getByRole("textbox", { name: "Fixed appearance" }),
      ).toHaveValue("Brown eyes");
      await expect(
        dialog.getByRole("textbox", { name: "Default costume" }),
      ).toHaveValue(i ? "Gold cloak" : "Green coat");
      await expect(
        page
          .getByRole("combobox", { name: "Default portrait" })
          .locator("option:checked"),
      ).toHaveText(i ? "Right" : "Front");
      await expect(field("Voice number")).toHaveValue(i ? "3" : "");
      const preview = field("Voice preview for Shaw");
      await expect(preview).toHaveCount(i ? 0 : 1);
      if (i === 0) {
        const response = await page.request.get(
          studio.url + (await preview.getAttribute("src")),
        );
        expect((await response.body()).equals(voice.buffer)).toBe(true);
        await dialog
          .getByRole("textbox", { name: "Default costume" })
          .fill("Silver coat");
        await button("Apply changes").click();
        await button("Close Cast").click();
        await button("Save storyboard").click();
        await expect(page.getByLabel("Storyboard status")).toHaveText(
          "Saved revision 2",
        );
      }
    }
  } finally {
    await studio.stop();
  }
});
