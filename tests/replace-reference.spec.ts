import { expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";
import { test, station } from "./planning-fixture.ts";
import { generateFilm } from "./studio.ts";
import { footage } from "./footage.ts";
import { playFilm } from "./cyclist.ts";

test("replace a portrait across a finished film and render every shot again", async ({
  page,
  studio,
}) => {
  await page.waitForURL(/project=/);
  const endpoint = `/api/projects/${new URL(page.url()).searchParams.get("project")}`;
  const project = new URL(endpoint, page.url());
  const original = readFileSync("examples/cyclist/approach.jpg");
  const setting = readFileSync("examples/cyclist/signal-box.jpg");
  const portrait = readFileSync("examples/cyclist/rider.jpg");
  async function upload(name: string, data: Buffer) {
    const response = await page.request.post(`${project}/images?name=${name}`, {
      data,
    });
    expect(response.ok()).toBeTruthy();
    return (await response.json()).id as string;
  }
  const character = {
    role: "Character",
    imageId: await upload("actor.jpg", original),
  };
  const place = {
    role: "Setting",
    imageId: await upload("station.jpg", setting),
  };
  const saved = await page.request.post(`${project}/storyboard`, {
    data: {
      ...blankStoryboard(),
      filmPreset: "wide",
      cast: [
        {
          name: "Rider",
          id: "rider",
          appearance: "",
          costume: "",
          portraitIds: [character.imageId],
          defaultPortraitId: character.imageId,
        },
      ],
      defaults: { profile: "h3-ref2va@1", references: [place] },
      scenes: { Station: { references: [place] } },
      shots: [
        {
          ...blankShot(),
          cast: [{ memberId: "rider" }],
          portraitFirst: true,
          duration: 10,
          prompt: "<Picture 1> enters <Picture 2>.",
        },
        {
          ...blankShot(),
          cast: [{ memberId: "rider" }],
          scene: "Station",
          duration: 5,
          prompt: "At <Picture 1>, <Picture 2> waits.",
        },
        {
          ...blankShot(),
          duration: 5,
          prompt: "Pan across <Picture 1>.",
          inputs: { references: [place] },
        },
      ],
    },
  });
  expect(saved.ok()).toBeTruthy();
  await page.reload();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const click = (name: string) => button(name).click();
  const g = studio.generator;
  const clip = footage("blue", 10, true);
  for (let i = 1; i <= 6; i++) g.outputOverrides.set(i, clip);
  await generateFilm(page);
  await expect(button("Review cut")).toBeVisible({ timeout: 60000 });
  await playFilm(page);
  const player = page.getByLabel("Film player");
  const first = "/api/films/1/media";
  await expect(player).toHaveAttribute("src", first);
  await click("Storyboard");
  await click("Lock shot");
  await page.getByRole("button", { name: /^2\./ }).click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await page.getByLabel("Edit settings for").selectOption("project");
  await expect(
    page.getByText(/Reference changes affect shot 1 \(locked\).*Unlock/),
  ).toBeVisible();
  await expect(page.getByLabel("Setting input")).toBeDisabled();
  await page.getByLabel("Edit settings for").selectOption("scene");
  await expect(
    page.getByText("Reference changes affect shot 2."),
  ).toBeVisible();
  await expect(page.getByLabel("Setting input")).toBeEnabled();
  await page.getByRole("button", { name: /^1\./ }).click();
  await click("Unlock shot");
  await click("Manage images");
  await click("actor.jpg");
  await expect(
    page.getByText("Shot 1 · <Picture 1> · Character · Project defaults"),
  ).toBeVisible();
  await expect(
    page.getByText("Shot 2 · <Picture 2> · Character · Scene · Station"),
  ).toBeVisible();
  await click("Replace image everywhere");
  const dialog = page.getByRole("dialog", { name: "Replace image everywhere" });
  await expect(dialog).toContainText("2 shots");
  await dialog
    .getByLabel("Upload replacement")
    .setInputFiles("examples/cyclist/rider.jpg");
  await expect(dialog.getByAltText("Original reference")).toBeVisible();
  await expect(dialog.getByAltText("Replacement reference")).toBeVisible();
  await click("Apply replacement");
  await click("Close images");
  await click("Save storyboard");
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 2",
  );
  await page.reload();
  g.faults.holdMedia = true;
  let accept = () => {};
  const pending = new Promise<void>((resolve) => {
    accept = resolve;
  });
  await page.route("**/films", async (route) => {
    if (route.request().method() === "POST") await pending;
    await route.continue();
  });
  await generateFilm(page);
  await expect(
    page.getByRole("heading", { name: "Starting film" }),
  ).toBeVisible();
  await expect(button("Review cut")).toBeHidden();
  await expect(page.getByText("Film complete", { exact: true })).toBeHidden();
  await click("Review & export");
  await expect(
    page.getByRole("heading", { name: "Previous cut" }),
  ).toBeVisible();
  accept();
  await expect.poll(() => g.submissions.length, { timeout: 30000 }).toBe(4);
  await expect(
    page.getByRole("heading", { name: "Previous cut" }),
  ).toBeVisible();
  await expect(player).toHaveAttribute("src", first);
  g.release();
  await expect(page.getByText(/Cut 2 · storyboard revision 2/)).toBeVisible({
    timeout: 60000,
  });
  await playFilm(page);
  await expect(player).toHaveAttribute("src", "/api/films/2/media");
  await expect(
    page.getByRole("link", { name: "Play previous cut" }),
  ).toHaveAttribute("href", first);
  expect(
    (await page.request.get(new URL(first, page.url()).href)).ok(),
  ).toBeTruthy();
  expect(g.submissions).toHaveLength(6);
  for (const [index, graph] of g.submissions.entries()) {
    const actor = index < 3 ? original : portrait;
    const expected = [[actor, setting], [setting, actor], [setting]][index % 3];
    for (const [slot, bytes] of expected.entries()) {
      const [loader] = graph["136"].inputs[`ref_images.ref_image_${slot}`] as [
        string,
        number,
      ];
      expect(
        g.inputs.get(String(graph[loader].inputs.image))?.equals(bytes),
      ).toBe(true);
    }
  }
});

test("protect locked shots and cancel or replace a prop in the H3 Setting input", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const click = (name: string) => button(name).click();
  await click("Manage images");
  await page
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/approach.jpg");
  await page.getByLabel("Reference name").fill(station.subject);
  await page.getByLabel("Persistent details").fill(station.details);
  await page.getByLabel("Reference category").selectOption("Prop");
  await click("Close images");
  await click("Plan from a brief");
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits on the bench.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await click("Plan timed beats");
  await click("Use this plan");
  await click("Lock shot");
  await click("Manage images");
  await page
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/signal-box.jpg");
  await click("Station");
  await click("Replace image everywhere");
  const dialog = page.getByRole("dialog", { name: "Replace image everywhere" });
  await expect(dialog).toContainText("Unlock shot 1");
  await expect(button("Apply replacement")).toBeDisabled();
  await page.keyboard.press("Escape");
  await click("Close images");
  await click("Unlock shot");
  await click("Save storyboard");
  const status = page.getByLabel("Storyboard status");
  await expect(status).toHaveText("Saved revision 2");
  await click("Manage images");
  await click("Station");
  let resumeUpload = () => {};
  const waiting = new Promise<void>((resolve) => {
    resumeUpload = resolve;
  });
  await page.route("**/images?name=rider.jpg", async (route) => {
    await waiting;
    await route.continue();
  });
  await click("Replace image everywhere");
  const started = page.waitForRequest("**/images?name=rider.jpg");
  await dialog
    .getByLabel("Upload replacement")
    .setInputFiles("examples/cyclist/rider.jpg");
  await started;
  await click("Cancel");
  for (const action of ["Cancel", "Apply replacement"]) {
    await click("Replace image everywhere");
    await expect(dialog).toContainText("1 shot affected");
    const picker = dialog.getByLabel("Replacement from library");
    const option = picker
      .locator("option")
      .filter({ hasText: "signal-box.jpg" });
    await picker.selectOption({ label: await option.innerText() });
    if (action === "Cancel") {
      resumeUpload();
      await expect(button("rider.jpg")).toBeAttached();
      await expect(picker.locator("option:checked")).toContainText(
        "signal-box.jpg",
      );
    }
    await expect(dialog.getByAltText("Replacement reference")).toBeVisible();
    await click(action);
    if (action === "Cancel")
      await expect(status).toHaveText("Saved revision 2");
  }
  await click("Close images");
  await click("Save storyboard");
  await expect(status).toHaveText("Saved revision 3");
  await page.reload();
  await click("Manage images");
  await click("signal-box.jpg");
  await expect(button("Edit shot 1")).toBeVisible();
  await click("Station");
  await expect(page.getByText("No assigned shots")).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(1);
});
