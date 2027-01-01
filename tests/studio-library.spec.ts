import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

test("a Character needs only a name and survives a studio restart without a film", async ({
  page,
}, info) => {
  const library = info.outputPath("library");
  let studio = await startStudio(library);
  try {
    await page.goto(studio.url);
    await page.getByRole("link", { name: "Characters" }).click();
    await page.getByRole("button", { name: "New Character" }).click();
    await page.getByLabel("Character name").fill("Professor Shaw");
    await page.getByRole("button", { name: "Save Character" }).click();
    const shaw = page.getByRole("button", { name: "Professor Shaw" });
    await expect(shaw).toBeVisible();
    await studio.stop();
    studio = await startStudio(library);
    await page.goto(`${studio.url}/characters`);
    await expect(shaw).toBeVisible();
    await shaw.click();
    const retire = page.getByRole("button", { name: "Retire Character" });
    await expect(retire).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await retire.click();
    await expect(page.getByText(/A name is enough/)).toBeVisible();
    await page.reload();
    await expect(page.getByText(/A name is enough/)).toBeVisible();
    await expect(shaw).toHaveCount(0);
  } finally {
    await studio.stop();
  }
});

test("renaming preserves each Character's details even when names coincide", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.goto(`${studio.url}/characters`);
    const save = page.getByRole("button", { name: "Save Character" });
    const name = page.getByLabel("Character name");
    for (const person of ["Edith", "Shaw"]) {
      await page.getByRole("button", { name: "New Character" }).click();
      await name.fill(person);
      await save.click();
    }
    await page.getByRole("button", { name: "Edith" }).click();
    await expect(name).toBeVisible();
    await name.fill("Shaw");
    await page.getByLabel("Fixed appearance").fill("Grey curls");
    await page.getByLabel("Default costume").fill("Raincoat");
    await page.getByLabel("Notes").fill("Station master");
    await save.click();
    const duplicates = page.getByRole("button", { name: "Shaw" });
    await expect(duplicates).toHaveCount(2);
    await page.reload();
    await duplicates.filter({ hasText: "Grey curls" }).click();
    await expect(name).toHaveValue("Shaw");
    await expect(page.getByLabel("Fixed appearance")).toHaveValue("Grey curls");
    await expect(page.getByLabel("Default costume")).toHaveValue("Raincoat");
    await expect(page.getByLabel("Notes")).toHaveValue("Station master");
  } finally {
    await studio.stop();
  }
});

for (const kind of ["Character", "Setting"]) {
  const collection = `${kind.toLowerCase()}s`;
  test(`deleting an unused ${kind} requires confirmation and removes its history`, async ({
    page,
  }, info) => {
    const library = info.outputPath("library");
    const studio = await startStudio(library);
    try {
      const url = `${studio.url}/api/${collection}`;
      const original = await (
        await page.request.post(url, { data: { name: "Shaw" } })
      ).json();
      const edit = await page.request.post(url, {
        data: { ...original, name: "Edith" },
      });
      expect(edit.ok()).toBeTruthy();
      const other = kind === "Setting" ? "characters" : "settings";
      const wrongKind = await page.request.post(
        `${studio.url}/api/${other}/${original.id}/delete`,
        { data: await edit.json() },
      );
      expect(wrongKind.status()).toBe(400);
      const stale = await page.request.post(`${url}/${original.id}/delete`, {
        data: original,
      });
      expect(stale.status()).toBe(400);
      await page.goto(`${studio.url}/${collection}`);
      await page.getByRole("button", { name: "Edith" }).click();
      const remove = page.getByRole("button", { name: `Delete ${kind}` });
      page.once("dialog", (d) => d.dismiss());
      await remove.click();
      await expect(remove).toBeEnabled();
      page.once("dialog", (d) => d.accept());
      await remove.click();
      await expect(page.getByText(/A name is enough/)).toBeVisible();
      await page.reload();
      await expect(page.getByText(/A name is enough/)).toBeVisible();
    } finally {
      await studio.stop();
    }
    const db = new DatabaseSync(join(library, "library.sqlite"), {
      readOnly: true,
    });
    try {
      for (const table of ["studio_entries", "studio_revisions"])
        expect(db.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
    } finally {
      db.close();
    }
  });
}
