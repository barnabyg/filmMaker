import { expect, test as base, type Page } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

const test = base.extend({
  page: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("backend"));
    try {
      const studio = await startStudio(
        info.outputPath("library"),
        generator.url,
      );
      try {
        await page.goto(studio.url);
        await use(page);
      } finally {
        await studio.stop();
      }
    } finally {
      await generator.stop();
    }
  },
});

async function createProject(page: Page, name: string) {
  await page.getByLabel("Project name").fill(name);
  await page.getByLabel("Full H3 takes").uncheck();
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 0",
  );
}

test("expand a long scenario and keep edits on Escape and Close", async ({
  page,
}) => {
  await createProject(page, "Night train");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const scenario = page.getByLabel("Scenario");
  const expand = page.getByRole("button", { name: "Expand editor" });
  const draft = "A train pulls in.\n".repeat(40);
  await scenario.fill(draft);
  await scenario.press("Control+End");
  await scenario.press("Shift+Tab");
  await expect(expand).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(scenario).toBeFocused();
  await expect(scenario).toBeInViewport({ ratio: 1 });
  expect((await scenario.boundingBox())?.height).toBeGreaterThan(350);
  await scenario.pressSequentially("Rain.");
  await scenario.press("Escape");
  await expect(expand).toBeFocused();
  await expect(scenario).toHaveValue(`${draft}Rain.`);
  await page.setViewportSize({ width: 390, height: 844 });
  await expand.click();
  await expect(scenario).toBeInViewport({ ratio: 1 });
  await scenario.pressSequentially(" Dawn.");
  const close = page.getByRole("button", { name: "Close editor" });
  await expect(close).toBeInViewport({ ratio: 1 });
  await close.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(scenario).toHaveValue(`${draft}Rain. Dawn.`);
});

test("restoring a draft recovers shot order, prompts, brief and inherited settings before an explicit save", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await createProject(page, "Station");
  for (const prompt of ["Platform", "Ticket office"]) {
    await page.getByRole("button", { name: "Add shot", exact: true }).click();
    await page.getByLabel("Render prompt", { exact: true }).fill(prompt);
  }
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByLabel("Scenario").fill("Last train of the night");
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await page.getByLabel("Scene name").fill("Platform");
  await page.getByLabel("Edit settings for").selectOption("project");
  await page.getByLabel("Project workflow").selectOption("wan-opening@1");
  await page.getByLabel("Edit settings for").selectOption("scene");
  await page.getByLabel("Scene workflow").selectOption("wan-text@1");
  await page.getByRole("button", { name: "Expand editor" }).click();
  const editor = page.getByRole("dialog", { name: "Shot 2 prompt editor" });
  await editor.getByRole("textbox").fill("Dark ticket office");
  await editor.getByRole("button", { name: "Close editor" }).click();
  await expect(
    page.getByRole("button", {
      name: /^2\. Platform · Dark ticket office/,
      pressed: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Move up" }).click();
  await page.reload();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await expect(
    page.getByRole("button", { name: /^1\. Platform/ }),
  ).toBeVisible();
  const restore = page.getByRole("button", { name: "Restore draft" });
  await expect(restore).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Render", exact: true }).click();
  await expect(restore).toBeVisible();
  const generate = page.getByRole("button", { name: "Render final now" });
  await expect(generate).toBeDisabled();
  await expect(generate).toHaveAccessibleDescription(/restore or discard/i);
  await page.getByRole("button", { name: "Go to storyboard" }).press("Enter");
  await expect(restore).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Discard draft" }),
  ).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel("Storyboard status")).toBeInViewport({
    ratio: 1,
  });
  await expect(
    page.getByLabel("Render prompt", { exact: true }),
  ).toBeInViewport({ ratio: 1 });
  await restore.press("Enter");
  await expect(page.getByLabel("Storyboard status")).toBeInViewport({
    ratio: 1,
  });
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Unsaved changes",
  );
  await expect(
    page.getByRole("button", { name: /^1\. Platform · Dark ticket office/ }),
  ).toBeVisible();
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    "Dark ticket office",
  );
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await expect(page.getByLabel("Scenario")).toHaveValue(
    "Last train of the night",
  );
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await page.getByLabel("Edit settings for").selectOption("project");
  await expect(page.getByLabel("Project workflow")).toHaveValue(
    "wan-opening@1",
  );
  await page.getByLabel("Edit settings for").selectOption("scene");
  await expect(page.getByLabel("Scene workflow")).toHaveValue("wan-text@1");
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 2",
  );
  await page.reload();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 2",
  );
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    "Dark ticket office",
  );
  await expect(restore).toHaveCount(0);
});

test("a rejected save stays recoverable in its project until explicitly discarded", async ({
  page,
}) => {
  await createProject(page, "Late train");
  const indicator = page.getByRole("status", { name: "Storyboard save state" });
  await expect(indicator).toHaveText("New storyboard");
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill("Engine departs");
  const quickSave = indicator.getByRole("button", {
    name: "Unsaved changes · Save",
  });
  await expect(indicator).toBeInViewport({ ratio: 1 });
  await quickSave.click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await expect(indicator).toHaveText("Saved");
  await expect(indicator.getByRole("button")).toHaveCount(0);
  await prompt.fill("Empty platform");
  await expect(quickSave).toBeEnabled();
  await prompt.fill("Engine departs");
  await expect(indicator).toHaveText("Saved");
  await prompt.fill("Empty platform");
  await page.getByLabel("Cut duration (seconds)", { exact: true }).fill("99");
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: /^Error: Shot 1.*Duration/ }),
  ).toBeVisible();
  await expect(indicator.getByRole("button")).toHaveText("Save failed · Retry");
  await page.getByRole("link", { name: "filmMaker" }).click();
  await createProject(page, "Morning train");
  await expect(page.getByRole("button", { name: "Restore draft" })).toHaveCount(
    0,
  );
  await page.getByRole("link", { name: "filmMaker" }).click();
  await page.getByRole("link", { name: "Late train" }).click();
  await expect(indicator).toHaveText("Unsaved browser draft");
  await expect(indicator.getByRole("button")).toHaveCount(0);
  await page.getByRole("button", { name: "Restore draft" }).click();
  await expect(quickSave).toBeEnabled();
  await expect(prompt).toHaveValue("Empty platform");
  await expect(
    page.getByLabel("Cut duration (seconds)", { exact: true }),
  ).toHaveValue("99");
  await page.reload();
  const discard = page.getByRole("button", { name: "Discard draft" });
  await expect(discard).toBeVisible();
  await discard.click();
  await expect(discard).toHaveCount(0);
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await expect(prompt).toHaveValue("Engine departs");
  await page.reload();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await expect(discard).toHaveCount(0);
  await expect(prompt).toBeEditable();
});

test("running out of local storage warns the editor and saving clears the earlier draft", async ({
  page,
}) => {
  await createProject(page, "Dawn");
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill("Early light");
  // Simulate the browser refusing further writes after a draft already exists.
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Storage full", "QuotaExceededError");
    };
  });
  await prompt.fill("Sun rises");
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /Local draft recovery is unavailable/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.reload();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await expect(page.getByRole("button", { name: "Discard draft" })).toHaveCount(
    0,
  );
  await expect(prompt).toHaveValue("Sun rises");
});

async function savePrompt(page: Page, text: string, revision: number) {
  await page.getByLabel("Render prompt", { exact: true }).fill(text);
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    `Saved revision ${revision}`,
  );
}

test("restoring an older draft keeps the newer storyboard until an informed save", async ({
  page,
  browser,
}) => {
  await createProject(page, "Western approach");
  await page.getByRole("button", { name: "Add first shot" }).click();
  await savePrompt(page, "Signal at red", 1);
  const other = await browser.newPage();
  try {
    await page.getByLabel("Render prompt", { exact: true }).fill("Train waits");
    await other.goto(page.url());
    await savePrompt(other, "Signal at green", 2);
    await page.reload();
    const choice = page.getByRole("region", { name: "Storyboard draft" });
    await expect(choice).toContainText(
      /draft based on revision 1.*Saved revision 2/i,
    );
    await expect(
      choice.getByRole("button", { name: "Restore draft" }),
    ).toBeEnabled();
    await choice.getByRole("button", { name: "Restore draft" }).click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Unsaved changes",
    );
    await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
      "Train waits",
    );
    await other.reload();
    await expect(
      other.getByLabel("Render prompt", { exact: true }),
    ).toHaveValue("Signal at green");
    const save = page.getByRole("button", {
      name: "Save storyboard",
      exact: true,
    });
    const confirmation = page.waitForEvent("dialog");
    const submitting = save.click();
    const dialog = await confirmation;
    const message = dialog.message();
    await dialog.dismiss();
    await submitting;
    expect(message).toMatch(/draft based on revision 1.*saved revision 2/i);
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Unsaved changes",
    );
    page.once("dialog", (dialog) => dialog.accept());
    await save.click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 3",
    );
    await other.reload();
    await expect(
      other.getByLabel("Render prompt", { exact: true }),
    ).toHaveValue("Train waits");
  } finally {
    await other.close();
  }
});

test("a new save while choosing or editing asks again before the stale draft can replace it", async ({
  page,
  browser,
}) => {
  await createProject(page, "Crossing");
  await page.getByRole("button", { name: "Add first shot" }).click();
  await savePrompt(page, "Gate open", 1);
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill("Gate lowered");
  const other = await browser.newPage();
  try {
    await other.goto(page.url());
    await savePrompt(other, "Train passes", 2);
    await page.reload();
    const choice = page.getByRole("region", { name: "Storyboard draft" });
    const restore = choice.getByRole("button", { name: "Restore draft" });
    await expect(choice).toContainText(/revision 1.*Saved revision 2/);
    await savePrompt(other, "Signal clears", 3);
    await restore.click();
    await expect(choice).toContainText(/revision 1.*Saved revision 3/);
    await expect(prompt).toHaveValue("Signal clears");
    await restore.click();
    await prompt.fill("Gate stays down");
    await savePrompt(other, "Crossing empty", 4);
    page.once("dialog", (dialog) => dialog.accept());
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await expect(choice).toContainText(/revision 1.*Saved revision 4/);
    await restore.click();
    await expect(prompt).toHaveValue("Gate stays down");
    await page.reload();
    await expect(choice).toContainText(/revision 1.*Saved revision 4/);
    await savePrompt(other, "Gate lifts", 5);
    const discard = choice.getByRole("button", { name: "Discard draft" });
    await discard.click();
    await expect(choice).toContainText(/revision 1.*Saved revision 5/);
    await discard.click();
    await expect(choice).toHaveCount(0);
    await page.reload();
    await expect(prompt).toHaveValue("Gate lifts");
    await expect(choice).toHaveCount(0);
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 5",
    );
  } finally {
    await other.close();
  }
});

test("saving in another tab preserves the first tab's recoverable draft", async ({
  page,
  context,
}) => {
  await createProject(page, "Footbridge");
  await page.getByRole("button", { name: "Add first shot" }).click();
  await savePrompt(page, "Footbridge in fog", 1);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill("Lantern on bridge");
  await savePrompt(other, "Dawn over bridge", 2);
  await page.reload();
  const choice = page.getByRole("region", { name: "Storyboard draft" });
  await expect(choice).toContainText(/revision 1.*Saved revision 2/);
  await choice.getByRole("button", { name: "Restore draft" }).click();
  await expect(prompt).toHaveValue("Lantern on bridge");
});

test("reopening a save whose acknowledgement was lost recognizes the saved shot", async ({
  page,
}) => {
  await createProject(page, "Switchback");
  await page.getByRole("button", { name: "Add first shot" }).click();
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill("Train climbs the switchback");
  await page.route("**/storyboard", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch();
    await route.abort("connectionreset");
  });
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await expect(
    page.getByRole("alert").filter({ hasText: /fetch/i }),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await expect(prompt).toHaveValue("Train climbs the switchback");
  await expect(
    page.getByRole("region", { name: "Storyboard draft" }),
  ).toHaveCount(0);
  await expect(prompt).toBeEditable();
});

test("a tab opened after editing preserves both tabs' drafts on reload", async ({
  page,
  context,
}) => {
  await createProject(page, "Night crossing");
  await page.getByRole("button", { name: "Add first shot" }).click();
  await savePrompt(page, "Empty bridge", 1);
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill("Fog on bridge");
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  const restore = other.getByRole("button", { name: "Restore draft" });
  if (await restore.isVisible()) await restore.click();
  const otherPrompt = other.getByLabel("Render prompt", { exact: true });
  await otherPrompt.fill("Station lights");
  await page.reload();
  await page.getByRole("button", { name: "Restore draft" }).click();
  await expect(prompt).toHaveValue("Fog on bridge");
  await other.reload();
  await restore.click();
  await expect(otherPrompt).toHaveValue("Station lights");
});

test("reopening the project can recover a closed tab's draft after the opening tab saved", async ({
  page,
  context,
}) => {
  await createProject(page, "Level crossing");
  await page.getByRole("button", { name: "Add first shot" }).click();
  await savePrompt(page, "Crossing closed", 1);
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByLabel("Render prompt").fill("Lights flashing");
  await other.close();
  await page.reload();
  const restore = page.getByRole("button", { name: "Restore draft" });
  await expect(restore).toBeVisible();
  await restore.click();
  await expect(page.getByLabel("Render prompt")).toHaveValue("Lights flashing");
});

test("an unreadable recovery entry leaves new edits recoverable", async ({
  page,
}) => {
  await createProject(page, "Tunnel");
  await page.getByRole("button", { name: "Add first shot" }).click();
  await savePrompt(page, "Dark tunnel", 1);
  // The original browser draft format stored the raw board under the project key.
  const legacyKey =
    "filmMaker.storyboard.draft:" +
    new URL(page.url()).searchParams.get("project");
  await page.evaluate(
    (key) => localStorage.setItem(key, "{unfinished"),
    legacyKey,
  );
  await page.reload();
  const prompt = page.getByLabel("Render prompt");
  await prompt.fill("Light at the tunnel exit");
  await page.reload();
  const restore = page.getByRole("button", { name: "Restore draft" });
  await expect(restore).toBeVisible();
  await restore.click();
  await expect(prompt).toHaveValue("Light at the tunnel exit");
  expect(
    await page.evaluate((key) => localStorage.getItem(key), legacyKey),
  ).toBe("{unfinished");
});

test("restore separate dialogue from an older draft into Scenario and save it once", async ({
  page,
}) => {
  await createProject(page, "Night train");
  const id = new URL(page.url()).searchParams.get("project");
  await page.evaluate((id) => {
    localStorage.setItem(
      `filmMaker.storyboard.draft:${id}`,
      JSON.stringify({
        revision: 0,
        shots: [],
        brief: {
          scenario: "The guard asks: “Tickets?”",
          runtime: 20,
          style: "",
          dialogue: "Passenger: Here.",
        },
      }),
    );
  }, id);
  await page.reload();
  await page.getByRole("button", { name: "Restore draft" }).click();
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const combined = "The guard asks: “Tickets?”\n[Passenger]: “Here.”";
  await expect(page.getByLabel("Scenario")).toHaveValue(combined);
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await page.reload();
  await expect(page.getByLabel("Scenario")).toHaveValue(combined);
});
