import { expect, test as base, type Page } from "@playwright/test";
import type { Storyboard } from "../shared/storyboard.ts";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

const test = base.extend<{
  project: Awaited<ReturnType<typeof startGenerator>>;
}>({
  project: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("backend"));
    const studio = await startStudio(info.outputPath("library"), generator.url);
    try {
      await page.goto(studio.url);
      await page.getByLabel("Project name").fill("Moonrise");
      await page.getByLabel("Full H3 takes").uncheck();
      await page.getByRole("button", { name: "Create project" }).click();
      await page
        .getByRole("button", { name: "Storyboard", exact: true })
        .click();
      await page.getByLabel("Project workflow").selectOption("wan-text@1");
      await page.getByRole("button", { name: "Add first shot" }).click();
      await page.getByLabel("Render prompt").fill("Moon above the lake");
      await use(generator);
    } finally {
      await studio.stop();
      await generator.stop();
    }
  },
});

test("Generate preserves the selected draft shot until an explicit save and submits only the new revision", async ({
  page,
  project,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await button("Add shot").click();
  await prompt.fill("Old ending");
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await prompt.fill("New ending");
  const writes: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      /\/(storyboard|films)$/.test(request.url())
    )
      writes.push(request.url());
  });
  await button("Render").press("Enter");
  await expect(button("Render final now")).toBeDisabled();
  await expect(button("Render final now")).toHaveAccessibleDescription(
    /save.*storyboard/i,
  );
  expect(writes).toHaveLength(0);
  await page.route(
    "**/storyboard",
    (route) =>
      route.fulfill({ status: 503, json: { error: "Storage unavailable" } }),
    { times: 1 },
  );
  const save = button("Save & continue to render");
  await expect(save).toBeVisible();
  await save.press("Enter");
  await expect(button("Render final now")).toHaveAccessibleDescription(
    /Storage unavailable.*retry/i,
  );
  await expect(button("Render final now")).toBeDisabled();
  await expect(page.getByLabel("Film summary")).toContainText(
    "Saved revision 1",
  );
  await button("Go to storyboard").press("Enter");
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveValue("New ending");
  await button("Render").press("Enter");
  await save.press("Enter");
  await expect(page.getByLabel("Film summary")).toContainText(
    "Saved revision 2",
  );
  expect(project.submissions).toHaveLength(0);
  expect(writes.filter((url) => url.endsWith("/films"))).toHaveLength(0);
  await button("Render final now").click();
  await expect(button("Review cut")).toBeVisible({ timeout: 60000 });
  await button("Review cut").click();
  await expect(page.getByLabel("Film player")).toBeVisible();
  expect(writes.filter((url) => url.endsWith("/films"))).toHaveLength(1);
  expect(project.submissions.map((graph) => graph["5"].inputs.text)).toEqual([
    "Moon above the lake",
    "New ending",
  ]);
});

test("invalid edits return to the failing field before saving for render", async ({
  page,
  project,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  const duration = page.getByLabel("Cut duration (seconds)", { exact: true });
  await duration.fill("99");
  await button("Add shot").click();
  await page.getByLabel("Render prompt").fill("Lights fade");
  await button("Render").click();
  await page.getByText("Film format", { exact: true }).click();
  await page.getByLabel("Film frame rate").fill("25");
  await button("Save & continue to render").press("Enter");
  await expect(duration).toBeFocused();
  await duration.fill("1");
  await button("Save & continue to render").press("Enter");
  const summary = page.getByLabel("Film summary");
  await expect(summary).toContainText("25 fps");
  await expect(summary).toContainText("Saved revision 2");
  await expect(button("Render final now")).toBeEnabled();
  expect(project.submissions).toHaveLength(0);
});

test("film summary rounds the cut to export frames and withholds duration at invalid frame rates", async ({
  page,
  project,
}) => {
  await page
    .getByLabel("Cut duration (seconds)", { exact: true })
    .fill("0.0625");
  await page.getByRole("button", { name: "Render", exact: true }).click();
  await page.getByText("Film format", { exact: true }).click();
  const rate = page.getByLabel("Film frame rate");
  const summary = page.getByLabel("Film summary");
  await rate.fill("10");
  await expect(summary).toContainText("1 shot · 0.1 s");
  await rate.clear();
  await expect(summary).toContainText("1 shot · —");
  expect(project.submissions).toHaveLength(0);
});

test("a successful film poll clears only the connection alert and preserves a rejected pause", async ({
  page,
  project,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Add shot").click();
  await page.getByLabel("Render prompt", { exact: true }).fill("Clouds part");
  await button("Save storyboard").click();
  await button("Render").click();
  project.faults.holdResponse = true;
  try {
    await button("Render final now").click();
    const pause = button("Pause after active shot");
    await expect(pause).toBeEnabled();
    let failPoll = true;
    await page.route("**/films", async (route) => {
      const action = route.request().method() === "POST";
      if (action || failPoll)
        await route.fulfill({
          status: 503,
          json: { error: action ? "Pause rejected" : "Unable to poll" },
        });
      else await route.continue();
    });
    await pause.click();
    const alert = (text: string) =>
      page.getByRole("alert").filter({ hasText: text });
    await expect(alert("Unable to poll")).toBeVisible();
    failPoll = false;
    await expect(alert("Unable to poll")).toHaveCount(0);
    await expect(alert("Pause rejected")).toBeVisible();
  } finally {
    project.release();
  }
});

test("an old success cannot clear a newer connection failure on Render", async ({
  page,
  project,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Save storyboard").click();
  await button("Render").click();
  const generate = button("Render final now");
  await expect(generate).toBeEnabled();
  await page.getByText("Film format", { exact: true }).click();
  const rate = page.getByLabel("Film frame rate");
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/storyboard/preflight", async (route) => {
    if (route.request().postDataJSON().settings.fps === 25) {
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    } else {
      await route.abort("connectionfailed");
    }
  });
  const old = page.waitForRequest("**/storyboard/preflight");
  await rate.fill("25");
  const request = await old;
  try {
    await rate.fill("26");
    await expect(generate).toHaveAccessibleDescription(
      /could not reach the studio.*Check storyboard/i,
    );
  } finally {
    release();
  }
  const response = await request.response();
  expect(response?.ok()).toBe(true);
  await response?.finished();
  await page.unroute("**/storyboard/preflight");
  await button("Generation details").click();
  await page.getByRole("link", { name: /resolve the problem/i }).press("Enter");
  await expect(button("Check storyboard")).toBeFocused();
  await expect(generate).toBeDisabled();
  await button("Check storyboard").press("Enter");
  await expect(generate).toBeEnabled();
  await expect(rate).toHaveValue("26");
  expect(project.submissions).toHaveLength(0);
});

test("a viewpoint needs a camera position in this shot even when the previous shot locates Maya", async ({
  page,
  project,
}) => {
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill("Maya stands behind the ticket counter.");
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  const ambiguous = "From Maya’s perspective, the courier approaches.";
  await prompt.fill(ambiguous);
  const check = page.getByRole("button", { name: "Check storyboard" });
  await check.click();
  const correction = page.getByRole("link", {
    name: /Shot 2.*camera position/i,
  });
  await expect(correction).toBeVisible();
  await expect(page.getByLabel("Workflow check")).toContainText(
    "“From Maya’s perspective”",
  );
  await correction.click();
  await expect(prompt).toHaveValue(ambiguous);
  await prompt.fill(
    "Eye-level POV from behind the ticket counter, looking across the lobby as the courier approaches the counter.",
  );
  await check.click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "2 shots ready",
  );
  await expect(correction).toHaveCount(0);
  expect(project.submissions).toHaveLength(0);
});

test("a duration correction opens the failing shot and checks without rendering", async ({
  page,
  project,
}) => {
  const duration = page.getByLabel("Cut duration (seconds)", { exact: true });
  await duration.fill("99");
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  await page.getByLabel("Render prompt").fill("The water ripples");
  const check = page.getByRole("button", { name: "Check storyboard" });
  await check.click();
  const correction = page.getByRole("link", { name: /Shot 1.*Duration/i });
  await expect(correction).toBeVisible();
  await correction.press("Enter");
  await expect(duration).toBeFocused();
  await expect(page.getByLabel("Render prompt")).toHaveValue(
    "Moon above the lake",
  );
  await expect(duration).toHaveAttribute("aria-invalid", "true");
  await expect(duration).toHaveAccessibleDescription(
    /0.0625–5 s.*1\/16 s.*16 fps.*Duration must/,
  );
  await duration.fill("1");
  await check.click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "2 shots ready",
  );
  await expect(correction).toHaveCount(0);
  await expect(duration).not.toHaveAttribute("aria-invalid", "true");
  expect(project.submissions).toHaveLength(0);
});

test("a failed LoRA check opens its inherited setting inside advanced inputs", async ({
  page,
  project,
}) => {
  const check = page.getByRole("button", { name: "Check storyboard" });
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await page.getByLabel("Edit settings for").selectOption("project");
  await page.getByLabel("LoRA overrides").selectOption("custom");
  await page.getByRole("button", { name: "Register installed LoRA" }).click();
  await page.getByLabel("Installed LoRA file").fill("missing.safetensors");
  await page.getByLabel("Compatible workflow").selectOption("wan-text@1");
  await page.getByLabel("Edit settings for").selectOption("shot");
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await check.click();
  const loraError = page.getByRole("link", {
    name: /Shot 1.*missing.safetensors/,
  });
  await expect(loraError).toBeVisible();
  await loraError.press("Enter");
  await expect(page.getByLabel("Installed LoRA file")).toBeFocused();
  await expect(
    page.getByLabel("Installed LoRA file"),
  ).toHaveAccessibleDescription(/missing.safetensors/);
  const strength = page.getByLabel("Strength", { exact: true });
  await strength.fill("3");
  await page.getByLabel("Edit settings for").selectOption("shot");
  await check.click();
  const strengthError = page.getByRole("link", {
    name: /strength between 0 and 2/,
  });
  await strengthError.press("Enter");
  await expect(strength).toBeFocused();
  await expect(strength).toHaveAccessibleDescription(
    /strength between 0 and 2/,
  );
  expect(project.submissions).toHaveLength(0);
});

test("a locked shot correction focuses the unlock action", async ({
  page,
  project,
}) => {
  await page.getByLabel("Cut duration (seconds)", { exact: true }).fill("99");
  await page.getByRole("button", { name: "Lock shot", exact: true }).click();
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  await page.getByLabel("Render prompt").fill("River crossing");
  await page.getByRole("button", { name: "Check storyboard" }).click();
  await page.getByRole("link", { name: /Shot 1.*Unlock shot/ }).press("Enter");
  await expect(
    page.getByRole("button", { name: "Unlock shot", exact: true }),
  ).toBeFocused();
  expect(project.submissions).toHaveLength(0);
});

test("Generate keeps the frame rate while correcting a missing H3 reference and submits once", async ({
  page,
  project,
}) => {
  await page.getByLabel("Cut duration (seconds)", { exact: true }).fill("4");
  const advanced = page.getByText("Advanced shot inputs", { exact: true });
  await advanced.click();
  await page.getByLabel("Planned workflow").selectOption("h3-ref2va@1");
  await page.getByLabel("Reference overrides").selectOption("custom");
  await advanced.click();
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await button("Render").click();
  await page.getByText("Film format", { exact: true }).click();
  await page.getByLabel("Film frame rate").fill("25");
  const generate = button("Render final now");
  await expect(generate).toBeDisabled();
  await page.getByRole("button", { name: "Check storyboard" }).click();
  await page
    .getByRole("link", { name: /Shot 1.*character image/i })
    .press("Enter");
  const setting = page.getByLabel("Setting input");
  await expect(setting).toBeFocused();
  await expect(setting).toHaveAccessibleDescription(/character image/i);
  await button("Manage images").click();
  for (const image of ["rider.jpg", "signal-box.jpg"]) {
    await page
      .getByLabel("Import reference")
      .setInputFiles(`examples/cyclist/${image}`);
    await expect(page.getByLabel("Reference name")).toHaveValue(image);
  }
  await button("Close images").click();
  await button("Cast").click();
  await button("Create film-only character").click();
  await page.getByRole("dialog").getByLabel("Name").fill("Rider");
  await button("rider.jpg").click();
  await button("Add member").click();
  await button("Close Cast").click();
  await page.getByLabel("Show Rider").check();
  await page
    .getByLabel("Setting input")
    .selectOption({ label: "signal-box.jpg" });
  await button("Save & continue to render").click();
  await expect(page.getByLabel("Film summary")).toContainText(
    "Saved revision 2",
  );
  await expect(page.getByLabel("Film summary")).toContainText("25 fps");
  await expect(generate).toBeEnabled();
  expect(project.submissions).toHaveLength(0);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/films"))
      requests.push(request.url());
  });
  await generate.dblclick();
  await expect.poll(() => project.submissions.length).toBe(1);
  expect(requests).toHaveLength(1);
});

test("export timing changes the shortest supported cut at the current shot boundary", async ({
  page,
  project,
}) => {
  await page.getByText("Film format", { exact: true }).click();
  await page.getByLabel("Film frame rate").fill("1");
  const duration = page.getByLabel("Cut duration (seconds)", { exact: true });
  await expect(duration).toHaveAccessibleDescription(/0.5–5 s.*1\/16 s.*1 fps/);
  await duration.fill("0.5");
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  await page.getByLabel("Render prompt").fill("Moonset");
  await expect(duration).toHaveAccessibleDescription(/1–5 s.*1\/16 s.*1 fps/);
  const rate = page.getByLabel("Film frame rate");
  await rate.fill("481");
  await page.getByText("Film format", { exact: true }).click();
  await page.getByRole("button", { name: "Check storyboard" }).click();
  await page
    .getByRole("link", { name: /Use a whole frame rate/ })
    .press("Enter");
  await expect(rate).toBeFocused();
  await expect(rate).toHaveAccessibleDescription(/a whole frame rate/);
  expect(project.submissions).toHaveLength(0);
});

test("a project-wide check reveals the film brief and focuses the invalid runtime", async ({
  page,
  project,
}) => {
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const runtime = page.getByLabel("Target runtime (seconds)");
  await runtime.fill("0");
  await page.getByRole("button", { name: "Render", exact: true }).click();
  await page.getByRole("button", { name: "Check storyboard" }).click();
  await page.getByRole("link", { name: /Target runtime must/ }).press("Enter");
  await expect(runtime).toBeFocused();
  await expect(runtime).toHaveAccessibleDescription(/at most 3600/);
  expect(project.submissions).toHaveLength(0);
});

test("an incomplete second shot blocks generation but permits saving on reopening", async ({
  page,
  project,
}) => {
  await page.getByRole("button", { name: "Add shot", exact: true }).click();
  await page.getByLabel("Render prompt").fill("Water ripples");
  await page.getByLabel("Cut duration (seconds)").fill("4");
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await page.getByLabel("Planned workflow").selectOption("h3-ref2va@1");
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.reload();
  await page.getByLabel("Render prompt").fill("Moon on the horizon");
  await page.getByRole("button", { name: "Render", exact: true }).click();
  const generate = page.getByRole("button", { name: "Render final now" });
  await expect(generate).toHaveAccessibleDescription(/Shot 2.*character/i);
  await expect(generate).toBeDisabled();
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Save storyboard", exact: true }),
  ).toBeEnabled();
  expect(project.submissions).toHaveLength(0);
});

test("a stale generation opens the newly saved revision before the next render", async ({
  page,
  browser,
  project,
}) => {
  const save = page.getByRole("button", {
    name: "Save storyboard",
    exact: true,
  });
  await save.click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.getByRole("button", { name: "Render", exact: true }).click();
  const generate = page.getByRole("button", { name: "Render final now" });
  await expect(generate).toBeEnabled();
  const other = await browser.newPage();
  try {
    await other.goto(page.url());
    await other.getByLabel("Render prompt").fill("Clouds part");
    await other
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await expect(other.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 2",
    );
    await generate.click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await expect(page.getByLabel("Render prompt")).toHaveValue("Clouds part");
    await expect(page.getByLabel("Storyboard status")).toContainText(
      /revision 2/i,
    );
    expect(project.submissions).toHaveLength(0);
    await page.getByRole("button", { name: "Render", exact: true }).click();
    await generate.click();
    await expect.poll(() => project.submissions.length).toBe(1);
    expect(project.submissions[0]["5"].inputs.text).toBe("Clouds part");
  } finally {
    await other.close();
  }
});

test("a LightX2V stage correction focuses the matching noise stage", async ({
  page,
  project,
}) => {
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await page.getByLabel("Planned workflow").selectOption("wan-opening@1");
  await page.getByLabel("LoRA overrides").selectOption("custom");
  await page.getByRole("button", { name: "Use LightX2V pair" }).click();
  const stage = page.getByLabel("Noise stage").first();
  await stage.selectOption("low");
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await page.getByRole("button", { name: "Check storyboard" }).click();
  await page.getByRole("link", { name: /Shot 1/ }).press("Enter");
  await expect(stage).toBeFocused();
  await expect(stage).toHaveAccessibleDescription(/high noise stage/i);
  expect(project.submissions).toHaveLength(0);
});

async function reopenWithLegacyData(
  page: Page,
  change: (board: Storyboard) => void,
) {
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.route(
    "**/storyboard",
    async (route) => {
      const response = await route.fetch();
      const board: Storyboard = await response.json();
      change(board);
      await route.fulfill({ response, json: board });
    },
    { times: 1 },
  );
  await page.reload();
}

test("overlong trigger words from an earlier editor can be corrected inline", async ({
  page,
  project,
}) => {
  await reopenWithLegacyData(page, (board) => {
    board.shots[0].inputs = {
      loras: [
        {
          file: "night-rider.safetensors",
          profile: "wan-text@1",
          stage: "high",
          strength: 1,
          triggers: "x".repeat(2001),
        },
      ],
    };
  });
  await page.getByRole("button", { name: "Check storyboard" }).click();
  await page.getByRole("link", { name: /Shot 1/ }).press("Enter");
  const triggers = page.getByLabel("Trigger words", { exact: true });
  await expect(triggers).toBeFocused();
  await expect(triggers).toHaveAttribute("maxlength", "2000");
  await expect(triggers).toHaveAccessibleDescription(/2000/);
  await triggers.fill("NIGHTRIDER");
  await page.getByRole("button", { name: "Check storyboard" }).click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "1 shots ready",
  );
  expect(project.submissions).toHaveLength(0);
});

test("a reference card correction opens the card with the overlong details", async ({
  page,
  project,
}) => {
  await page.getByRole("button", { name: "Manage images" }).click();
  await page
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/rider.jpg");
  await page.getByLabel("Reference name").fill("Rider");
  await page.keyboard.press("Escape");
  await reopenWithLegacyData(page, (board) => {
    const card = Object.values(board.library ?? {})[0];
    card.details = "x".repeat(12001);
  });
  await page.getByRole("button", { name: "Render", exact: true }).click();
  await page.getByRole("button", { name: "Check storyboard" }).click();
  await page.getByRole("alert").getByRole("link").press("Enter");
  const details = page.getByLabel("Persistent details");
  await expect(details).toBeFocused();
  await expect(details).toHaveAttribute("maxlength", "12000");
  await expect(details).toHaveAccessibleDescription(/12000/);
  await details.fill("Yellow raincoat");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Check storyboard" }).click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "1 shots ready",
  );
  expect(project.submissions).toHaveLength(0);
});

test("correction edits an unused scene without changing the shot's current scene", async ({
  page,
  project,
}) => {
  const advanced = page.getByText("Advanced shot inputs", { exact: true });
  await advanced.click();
  const name = page.getByLabel("Scene name");
  await name.fill("Bridge");
  await page.getByLabel("Edit settings for").selectOption("scene");
  await page.getByLabel("LoRA overrides").selectOption("custom");
  await page.getByRole("button", { name: "Register installed LoRA" }).click();
  await page.getByLabel("Installed LoRA file").fill("night-rider.safetensors");
  await page.getByLabel("Strength", { exact: true }).fill("3");
  await name.fill("Station");
  await advanced.click();
  const check = page.getByRole("button", { name: "Check storyboard" });
  await check.click();
  await page.getByRole("alert").getByRole("link").press("Enter");
  const strength = page.getByLabel("Strength", { exact: true });
  await expect(strength).toBeFocused();
  await expect(name).toHaveValue("Station");
  await expect(page.getByLabel("Edit settings for")).toContainText("Bridge");
  await strength.fill("0.75");
  await check.click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "1 shots ready",
  );
  await page
    .getByRole("button", { name: "Save storyboard", exact: true })
    .click();
  await page.reload();
  await advanced.click();
  await expect(name).toHaveValue("Station");
  await page.getByLabel("Edit settings for").selectOption("scene");
  await expect(strength).toHaveCount(0);
  await name.fill("Bridge");
  await expect(strength).toHaveValue("0.75");
  expect(project.submissions).toHaveLength(0);
});

for (const state of ["locked", "empty"]) {
  test(`an unused scene can be corrected when the storyboard is ${state}`, async ({
    page,
    project,
  }) => {
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await page.getByLabel("Scene name").fill("Bridge");
    await page.getByLabel("Edit settings for").selectOption("scene");
    await page.getByLabel("LoRA overrides").selectOption("custom");
    await page.getByRole("button", { name: "Register installed LoRA" }).click();
    await page.getByLabel("Strength", { exact: true }).fill("3");
    await page.getByLabel("Scene name").fill("Station");
    if (state === "empty")
      await page.getByRole("button", { name: "Shot options" }).click();
    await page
      .getByRole("button", {
        name: state === "locked" ? "Lock shot" : "Remove shot",
        exact: true,
      })
      .click();
    const save = page.getByRole("button", {
      name: "Save storyboard",
      exact: true,
    });
    await save.click();
    const correction = page.getByRole("alert").getByRole("link");
    await expect(correction).toBeVisible();
    await correction.press("Enter");
    const strength = page.getByLabel("Strength", { exact: true });
    await expect(strength).toBeFocused();
    await strength.fill("0.75");
    await save.click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    if (state === "locked")
      await expect(
        page.getByRole("button", { name: "Unlock shot", exact: true }),
      ).toBeVisible();
    else
      await expect(
        page.getByRole("button", { name: "Add first shot", exact: true }),
      ).toBeVisible();
    expect(project.submissions).toHaveLength(0);
  });
}
