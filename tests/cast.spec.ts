import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";

test("Cast reuses portraits, renames a person and keeps each project's roster separate", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(studio.url);
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const create = async (name: string) => {
      await page.getByLabel("Project name").fill(name);
      await button("Create project").click();
      await expect(button("Cast")).toBeEnabled();
    };
    await create("Workshop");
    await button("References").click();
    await page.getByLabel("Import reference").drop({
      files: ["examples/cyclist/rider.jpg", "examples/cyclist/approach.jpg"],
    });
    await expect(button("approach.jpg")).toBeVisible();
    await button("rider.jpg").click();
    await page.getByLabel("Reference name").fill("Alice");
    await page.getByLabel("Persistent details").fill("Brown eyes");
    await expect(button("Create cast member")).toBeVisible();
    await button("Create cast member").click();
    const dialog = page.getByRole("dialog", { name: "Cast", exact: true });
    const field = (name: string) => dialog.getByLabel(name);
    await expect(field("Name")).toHaveValue("Alice");
    await expect(field("Fixed appearance")).toHaveValue("Brown eyes");
    await field("Default costume").fill("Blue jacket");
    await field("Voice number").fill("3");
    await button("approach.jpg").press("Enter");
    await field("Default portrait").selectOption({ label: "approach.jpg" });
    await button("Add member").click();
    await button("New member").click();
    await field("Name").fill(" ＡLICE ");
    await expect(dialog.getByRole("alert")).toContainText("different name");
    await expect(button("Add member")).toBeDisabled();
    await field("Name").fill("Bob");
    await button("Add member").click();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    const endpoint =
      studio.url +
      "/api/projects/" +
      new URL(page.url()).searchParams.get("project") +
      "/storyboard";
    const saved = await (await page.request.get(endpoint)).json();
    const [alice, bob] = saved.cast;
    expect(alice.portraitIds).toHaveLength(2);
    for (const invalid of [
      { id: alice.id },
      { name: " ALICE " },
      { name: "  " },
      { voice: 0 },
      { voice: "3" },
      { portraitIds: ["foreign"] },
      { portraitIds: [alice.portraitIds[0], alice.portraitIds[0]] },
      { defaultPortraitId: alice.defaultPortraitId },
    ]) {
      const response = await page.request.post(endpoint, {
        data: { ...saved, cast: [alice, { ...bob, ...invalid }] },
      });
      expect(response.status(), JSON.stringify(invalid)).toBe(400);
    }
    await page.reload();
    await expect(button("Cast")).toBeEnabled();
    await button("Cast").press("Enter");
    await button("Edit Alice").click();
    await expect(field("Default costume")).toHaveValue("Blue jacket");
    await expect(field("Voice number")).toHaveValue("3");
    await expect(
      field("Default portrait").locator("option:checked"),
    ).toHaveText("approach.jpg");
    await expect(button("Alice")).toHaveAttribute("aria-pressed", "true");
    await field("Name").fill("Ally");
    await button("Apply changes").click();
    await page.keyboard.press("Escape");
    await expect(button("Cast")).toBeFocused();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    expect((await (await page.request.get(endpoint)).json()).cast[0].id).toBe(
      alice.id,
    );
    await page.goto(studio.url);
    await create("Other");
    await button("Cast").click();
    await expect(dialog).toContainText("No cast members");
    await page.goto(studio.url);
    await page.getByRole("link", { name: "Workshop" }).click();
    await button("Cast").click();
    await expect(button("Edit Ally")).toBeVisible();
    await expect(button("Edit Bob")).toBeVisible();
    await page.route(`**/images/${alice.defaultPortraitId}`, (r) =>
      r.fulfill({ status: 404 }),
    );
    await button("Edit Ally").click();
    await expect(dialog).toContainText("Missing portrait");
    await button("approach.jpg").click();
    await expect(field("Default portrait")).toHaveValue("");
    await button("Apply changes").click();
    await expect(button("Remove Bob")).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await button("Remove Bob").click();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 3",
    );
    await page.reload();
    await button("Cast").click();
    await expect(button("Edit Ally")).toBeVisible();
    await expect(button("Edit Bob")).toHaveCount(0);
    await button("Close Cast").click();
    await button("References").click();
    await expect(button("approach.jpg")).toBeVisible();
  } finally {
    await studio.stop();
  }
});

test("a playable storyboard without Cast keeps earlier takes and protects assigned members", async ({
  page,
}, info) => {
  const generator = await startGenerator(
    info.outputPath("backend"),
    false,
    true,
  );
  generator.release();
  const studio = await startStudio(info.outputPath("library"), generator.url);
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Archive");
    await button("Create project").click();
    await button("Storyboard").click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    await button("Add shot").click();
    await page
      .getByLabel("Render prompt", { exact: true })
      .fill("A captain waves.");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    const endpoint =
      studio.url +
      "/api/projects/" +
      new URL(page.url()).searchParams.get("project");
    const read = async () =>
      (await page.request.get(`${endpoint}/storyboard`)).json();
    const initial = await read();
    expect(initial.cast).toBeUndefined();
    await generateFilm(page);
    await button("Review & export").click();
    const film = page.getByLabel("Film player");
    await expect(film).toBeVisible({ timeout: 60000 });
    const source = await film.getAttribute("src");
    const save = (data: unknown) =>
      page.request.post(`${endpoint}/storyboard`, { data });
    const upload = await page.request.post(
      `${endpoint}/images?name=rider.jpg`,
      { data: await readFile("examples/cyclist/rider.jpg") },
    );
    await expect(upload).toBeOK();
    const imageId = (await upload.json()).id;
    const shot = initial.shots[0];
    const legacy = await save({
      ...initial,
      scenes: { Harbour: { references: [{ role: "Character", imageId }] } },
      brief: {
        ...initial.brief,
        performances: [
          {
            shotId: shot.id,
            speaker: "Captain",
            text: "Ahoy",
            start: 0,
            end: 1,
            voice: 2,
            language: "English",
            offScreen: true,
          },
        ],
      },
      shots: [
        {
          ...shot,
          state: {
            facts: [{ subject: "Hat", attribute: "ribbon", start: "red" }],
            applied: "",
          },
        },
      ],
    });
    await expect(legacy).toBeOK();
    const old = await legacy.json();
    expect(old.cast).toBeUndefined();
    await page.reload();
    await button("Cast").click();
    await button("New member").click();
    await page.getByRole("dialog").getByLabel("Name").fill("Captain");
    await button("Add member").click();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 3",
    );
    await button("Review & export").click();
    await expect(film).toHaveAttribute("src", String(source));
    await expect
      .poll(() => film.evaluate((video: HTMLVideoElement) => video.videoWidth))
      .toBeGreaterThan(0);
    const updated = await read();
    expect(updated.scenes).toEqual(old.scenes);
    expect(updated.shots).toEqual(old.shots);
    expect(updated.brief).toEqual(old.brief);
    const memberId = updated.cast[0].id;
    const assigned = {
      ...updated,
      shots: [{ ...updated.shots[0], cast: [{ memberId }] }],
    };

    expect((await save({ ...assigned, cast: [] })).status()).toBe(400);
    await expect(await save(assigned)).toBeOK();
    await page.reload();
    await button("Cast").click();
    await expect(button("Remove Captain")).toBeDisabled();
    await expect(page.getByRole("dialog")).toContainText("Shot 1");
    expect(generator.submissions).toHaveLength(1);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});
