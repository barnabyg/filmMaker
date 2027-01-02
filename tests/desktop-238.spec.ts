import { expect, test } from "@playwright/test";
import { startStudio } from "./studio.ts";

for (const [kind, first, second] of [
  ["Character", "Alice", "Ruth"],
  ["Setting", "Station", "Yard"],
]) {
  test(`${kind} search keeps drafts and returns focus when switching is cancelled`, async ({
    page,
  }, info) => {
    const studio = await startStudio(info.outputPath("library"));
    try {
      await page.goto(studio.url);
      await page.getByRole("link", { name: `${kind}s` }).click();
      const button = (name: string) =>
        page.getByRole("button", { name, exact: true });
      const name = page.getByLabel(`${kind} name`);
      const save = button(`Save ${kind}`);
      for (const entry of [first, second]) {
        await button(`New ${kind}`).click();
        await name.fill(entry);
        await save.click();
        await expect(save).toBeHidden();
      }
      await button(first).press("Enter");
      const notes = page.getByLabel("Notes");
      await notes.fill("Hold this draft");
      const search = page.getByRole("searchbox", {
        name: `Search ${kind}s`,
      });
      await expect(search).toBeInViewport({ ratio: 1 });
      await search.fill(second.toUpperCase());
      await expect(button(first)).toBeHidden();
      await search.press("Tab");
      await expect(button(second)).toBeFocused();
      page.once("dialog", (d) => d.dismiss());
      await page.keyboard.press("Enter");
      await expect(button(second)).toBeFocused();
      await expect(notes).toHaveValue("Hold this draft");
      page.once("dialog", (d) => d.accept());
      await page.keyboard.press("Enter");
      await expect(name).toHaveValue(second);
      await expect(notes).toHaveValue("");
      await notes.fill("Keep this");
      await expect(save).toBeInViewport({ ratio: 1 });
      await save.press("Enter");
      await expect(save).toBeHidden();
      await page.reload();
      await button(second).press("Enter");
      await expect(notes).toHaveValue("Keep this");
      await button("Cancel").press("Enter");
      await expect(button(second)).toBeFocused();
    } finally {
      await studio.stop();
    }
  });
}

test("inspect named views without changing the saved default", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.goto(studio.url);
    const places = page.getByRole("link", { name: "Settings" });
    await expect(places).toContainText("Places");
    await places.click();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await button("New Setting").click();
    await page.getByLabel("Setting name").fill("Station");
    for (const [label, file] of [
      ["Office", "signal-box"],
      ["Platform", "approach"],
    ]) {
      await page.getByLabel("View description", { exact: true }).fill(label);
      await page
        .getByLabel("Upload view")
        .setInputFiles(`examples/cyclist/${file}.jpg`);
      await expect(
        page.getByRole("img", { name: label, exact: true }),
      ).toBeVisible();
    }
    const other = button("Preview view 2 · Platform");
    await other.press("Enter");
    await expect(other).toHaveAttribute("aria-pressed", "true");
    const preview = page.getByRole("img", { name: "Selected view · Platform" });
    const views = button("Preview view 1 · Office");
    for (const control of [
      preview,
      views,
      other,
      page.getByLabel("Setting name"),
      button("Save Setting"),
      button("Cancel"),
    ])
      await expect(control).toBeInViewport({ ratio: 1 });
    const bounds = await preview.boundingBox();
    const thumb = await views.boundingBox();
    if (!bounds || !thumb) throw Error("Missing view");
    expect(bounds.width).toBeGreaterThan(thumb.width);
    expect(bounds.x).toBeGreaterThanOrEqual(thumb.x + thumb.width - 1);
    await expect(page.getByLabel("Default view 1")).toBeChecked();
  } finally {
    await studio.stop();
  }
});

test("a portrait and voice stay beside Character details in a film", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.goto(studio.url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.getByLabel("Project name").fill("Arrival");
    await button("Create project").click();
    await button("Characters").click();
    await button("New Character").click();
    await page.getByLabel("Character name").fill("Alice");
    await page
      .getByLabel("Upload portrait")
      .setInputFiles("examples/cast/alice.png");
    const portrait = page.getByRole("img", { name: "alice.png" });
    await expect(portrait).toBeVisible();
    const voice = page.getByLabel("Upload voice reference");
    for (const control of [
      portrait,
      voice,
      page.getByLabel("Character name"),
      button("Save Character"),
      button("Cancel"),
      page.getByRole("searchbox", { name: "Search Characters" }),
    ])
      await expect(control).toBeInViewport({ ratio: 1 });
  } finally {
    await studio.stop();
  }
});
