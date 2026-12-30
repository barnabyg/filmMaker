import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";

test("linking portraits in Cast shows both shot references after reopening", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Meeting");
    await button("Create project").click();
    await button("Cast").click();
    for (const name of ["Alice", "Bob"]) {
      await button("Create film-only character").click();
      await page.getByRole("dialog").getByLabel("Name").fill(name);
      const file = `${name.toLowerCase()}.png`;
      await page
        .getByLabel("Import reference")
        .setInputFiles(`examples/cast/${file}`);
      await button(file).click();
      await expect(
        page.getByLabel("Default portrait").locator("option:checked"),
      ).toHaveText(file);
      await button("Add member").click();
    }
    await button("Close Cast").click();
    await button("Storyboard").click();
    await button("Add first shot").click();
    await page.getByLabel("Render prompt", { exact: true }).fill("Meeting");
    for (const name of ["Alice", "Bob"])
      await page.getByLabel(`Show ${name}`).check();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await page.reload();
    await button("Storyboard").click();
    const preview = page.getByRole("region", { name: "Preview of shot 1" });
    await expect(preview.getByRole("img")).toHaveAccessibleName("alice.png");
    await button("Reference 1 of 2 · Next").click();
    await expect(preview.getByRole("img")).toHaveAccessibleName("bob.png");
    await page.getByLabel("Bob text only").check();
    await expect(
      page.getByRole("group", { name: "Visible cast · 2" }),
    ).toContainText(/Show Bob.*Text only/);
  } finally {
    await studio.stop();
  }
});

test("visible Cast follows the shot through blocking, close-ups and a cutaway", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const field = (name: string) => page.getByLabel(name, { exact: true });
    await page.goto(studio.url);
    await field("Project name").fill("Relay");
    await button("Create project").click();
    await button("Film images").click();
    await field("Import reference").drop({
      files: ["examples/cyclist/rider.jpg", "examples/cyclist/approach.jpg"],
    });
    await expect(button("approach.jpg")).toBeVisible();
    await button("Close images").click();
    await button("Cast").click();
    for (const name of ["Alice", "Bob"]) {
      await button("Create film-only character").click();
      await page.getByRole("dialog").getByLabel("Name").fill(name);
      if (name === "Alice") {
        await field("Fixed appearance").fill("Brown eyes");
        await field("Default costume").fill("Jacket");
        await button("rider.jpg").click();
        await button("approach.jpg").click();
        await page
          .getByLabel("Default portrait")
          .selectOption({ label: "rider.jpg" });
      }
      await button("Add member").click();
    }
    await button("Close Cast").click();
    await button("Storyboard").click();
    await page.getByLabel("Project workflow").selectOption("wan-text@1");
    const add = async (prompt: string) => {
      await button("Add shot").click();
      await field("Render prompt").fill(prompt);
    };
    for (const reverse of [false, true]) {
      await add(reverse ? "Reverse" : "Shared");
      await expect(field("Show Alice")).toBeVisible();
      await field("Show Alice").check();
      await field("Show Bob").check();
      await field("Alice position").fill(reverse ? "Right" : "Left");
      await field("Bob position").fill(reverse ? "Left" : "Right");
      await field("Alice action").fill("Passes baton");
      await field("Bob action").fill("Receives baton");
      await field("Principal person").selectOption({ label: "Bob" });
    }
    await button("Lock shot").click();
    await expect(field("Show Alice")).toBeDisabled();
    await add("Return");
    await field("Show Alice").check();
    await expect(field("Alice portrait").locator("option:checked")).toHaveText(
      "Default · rider.jpg",
    );
    await field("Alice portrait").selectOption({ label: "approach.jpg" });
    await field("Alice costume").fill("Coat");
    await add("Empty");
    await button("Move up").click();
    await button("Cast").click();
    await expect(page.getByRole("dialog")).toContainText(
      "Shot 1, Shot 2, Shot 4",
    );
    await expect(button("Remove Alice")).toBeDisabled();
    await button("Edit Alice").click();
    await expect(button("approach.jpg")).toBeDisabled();
    await page.getByRole("dialog").getByLabel("Name").fill("Ally");
    await button("Apply changes").click();
    await button("Close Cast").click();
    await button("Save storyboard").click();
    await expect(field("Storyboard status")).toHaveText("Saved revision 1");
    await page.reload();
    await button("Storyboard").click();
    const endpoint =
      studio.url +
      "/api/projects/" +
      new URL(page.url()).searchParams.get("project") +
      "/storyboard";
    const saved = await (await page.request.get(endpoint)).json();
    const [alice, bob] = saved.cast;
    const [shared, reverse, empty, close] = saved.shots;
    expect(shared.cast).toMatchObject([
      { memberId: alice.id, position: "Left", action: "Passes baton" },
      {
        memberId: bob.id,
        position: "Right",
        principal: true,
        action: "Receives baton",
      },
    ]);
    expect(reverse.cast).toMatchObject([
      { position: "Right" },
      { position: "Left" },
    ]);
    expect(empty.cast ?? []).toEqual([]);
    expect(close.cast).toMatchObject([
      { memberId: alice.id, costume: "Coat", portraitId: alice.portraitIds[1] },
    ]);
    const reject = async (data: unknown) =>
      expect((await page.request.post(endpoint, { data })).status()).toBe(400);
    await reject({
      ...saved,
      shots: [shared, { ...reverse, cast: [] }, empty, close],
    });
    await reject({
      ...saved,
      cast: [{ ...alice, defaultPortraitId: alice.portraitIds[1] }, bob],
    });
    const identity = {
      subject: "Ally",
      identity: true,
      attribute: "person identity",
      start: "Blue eyes",
    };
    const withIdentity = (start: string) => ({
      ...saved,
      shots: [
        shared,
        reverse,
        empty,
        { ...close, state: { facts: [{ ...identity, start }], applied: "" } },
      ],
    });
    await reject(withIdentity("Blue eyes"));
    await page.getByRole("button", { name: /^4\. Return/ }).click();
    await expect(field("Show Ally")).toBeChecked();
    await expect(field("Show Bob")).not.toBeChecked();
    await expect(field("Ally portrait").locator("option:checked")).toHaveText(
      "approach.jpg",
    );
    for (const cast of [
      [{ memberId: "foreign" }],
      [shared.cast[0], shared.cast[0]],
      [{ memberId: bob.id, portraitId: alice.defaultPortraitId }],
      shared.cast.map((link: object) => ({ ...link, principal: true })),
    ]) {
      await reject({
        ...saved,
        shots: [{ ...shared, cast }, reverse, empty, close],
      });
    }
    await expect(
      await page.request.post(endpoint, { data: withIdentity("Brown eyes") }),
    ).toBeOK();
    await page.reload();
    await button("Storyboard").click();
    await page.getByRole("button", { name: /^4\. Return/ }).click();
    await page.getByText("Continuity facts", { exact: true }).click();
    await field("Starts as").fill("Blue eyes");
    await expect(page.getByText(/Keep Ally.*Brown eyes/)).toBeVisible();
  } finally {
    await studio.stop();
  }
});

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
    await button("Film images").click();
    await page.getByLabel("Import reference").drop({
      files: ["examples/cyclist/rider.jpg", "examples/cyclist/approach.jpg"],
    });
    await expect(button("approach.jpg")).toBeVisible();
    await button("Close images").click();
    await button("Cast").click();
    await button("Create film-only character").click();
    await button("rider.jpg").click();
    const dialog = page.getByRole("dialog", { name: "Cast", exact: true });
    const field = (name: string) => dialog.getByLabel(name);
    await field("Name").fill("Alice");
    await field("Fixed appearance").fill("Brown eyes");
    await field("Default costume").fill("Blue jacket");
    await field("Voice number").fill("3");
    await button("approach.jpg").press("Enter");
    await field("Default portrait").selectOption({ label: "approach.jpg" });
    await button("Add member").click();
    await button("Create film-only character").click();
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
    await expect(button("rider.jpg")).toHaveAttribute("aria-pressed", "true");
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
    await button("Film images").click();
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
    await page.getByLabel("Full H3 takes").uncheck();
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
      scenes: { Harbour: { references: [{ role: "Setting", imageId }] } },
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
    await button("Create film-only character").click();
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
    await button("Storyboard").click();
    await expect(page.getByLabel("Off-screen speaker · Ahoy")).toBeVisible();
    await page
      .getByLabel("Off-screen speaker · Ahoy")
      .selectOption({ label: "Captain" });
    await expect(page.getByLabel("Show Captain")).not.toBeChecked();
    await expect(
      page.getByLabel("Off-screen speaker · Ahoy"),
    ).toHaveAccessibleDescription(/Captain.*S2.*prompt/i);
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 4",
    );
    const speaking = await read();
    expect(speaking.brief.performances).toEqual([
      { ...old.brief.performances[0], memberId },
    ]);
    expect(speaking.shots).toEqual(old.shots);
    await page.reload();
    await button("Storyboard").click();
    await expect(page.getByLabel("Off-screen speaker · Ahoy")).toHaveValue(
      memberId,
    );
    const assigned = {
      ...speaking,
      shots: [{ ...updated.shots[0], cast: [{ memberId }] }],
    };

    expect((await save({ ...assigned, cast: [] })).status()).toBe(400);
    await expect(await save(assigned)).toBeOK();
    await page.reload();
    await button("Cast").click();
    await expect(button("Remove Captain")).toBeDisabled();
    await expect(page.getByRole("dialog")).toContainText("Shot 1");
    expect(generator.submissions).toHaveLength(1);
    await button("Close Cast").click();
    await button("Storyboard").click();
    await button("Shot options").click();
    await button("Remove shot").click();
    await button("Cast").click();
    await expect(button("Remove Captain")).toBeEnabled();
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

test("keyboard users can distinguish same-name portraits and change the default", async ({
  page,
}, info) => {
  const studio = await startStudio(info.outputPath("library"));
  try {
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const key = (value: string) => page.keyboard.press(value);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Twins");
    await button("Create project").click();
    await expect(button("Film images")).toBeEnabled();
    await button("Film images").press("Enter");
    await page.getByLabel("Import reference").drop({
      files: await Promise.all(
        ["rider", "approach"].map(async (file) => ({
          name: "portrait.jpg",
          mimeType: "image/jpeg",
          buffer: await readFile(`examples/cyclist/${file}.jpg`),
        })),
      ),
    });
    const names = ["portrait.jpg · c6db3d41", "portrait.jpg · 9deab908"];
    for (const name of names) await expect(button(name)).toBeVisible();
    await key("Escape");
    await expect(button("Film images")).toBeFocused();
    await key("Shift+Tab");
    await expect(button("Cast")).toBeFocused();
    await key("Enter");
    await expect(button("Create film-only character")).toBeFocused();
    await key("Enter");
    await expect(page.getByRole("dialog").getByLabel("Name")).toBeFocused();
    await page.keyboard.type("Alice");
    for (let i = 0; i < 4; i++) await key("Tab");
    await expect(
      page.getByLabel("Upload voice reference for Alice"),
    ).toBeFocused();
    await key("Tab");
    await expect(page.getByLabel("Import reference")).toBeFocused();
    await key("Tab");
    for (const name of names) {
      await expect(button(name)).toBeFocused();
      await key("Space");
      await expect(button(name)).toHaveAttribute("aria-pressed", "true");
      await key("Tab");
    }
    const portrait = page.getByLabel("Default portrait");
    await expect(portrait).toBeFocused();
    await expect(portrait.locator("option:checked")).toHaveText(names[0]);
    await key("End");
    await expect(portrait.locator("option:checked")).toHaveText(names[1]);
    await key("Tab");
    await expect(button("Add member")).toBeFocused();
    await key("Enter");
    await key("Escape");
    await expect(button("Cast")).toBeFocused();
    await button("Storyboard").press("Enter");
    await button("Add shot").press("Enter");
    await page.getByLabel("Show Alice").press("Space");
    await expect(
      page.getByLabel("Alice portrait").locator("option:checked"),
    ).toHaveText(`Default · ${names[1]}`);
  } finally {
    await studio.stop();
  }
});
