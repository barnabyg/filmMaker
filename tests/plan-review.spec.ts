import { once } from "node:events";
import { createServer } from "node:http";
import { expect, test as base } from "@playwright/test";
import { cyclistPrompt } from "./h3-draft.ts";
import { generateFilm, startStudio } from "./studio.ts";
import { startGenerator } from "./generator.ts";

function shot(action: string, profile = "wan-opening@1") {
  return {
    action,
    profile,
    prompt: action,
    duration: 5,
    subjects: "",
    framing: "",
    sound: "",
    dialogue: "",
    startState: "",
    endState: "",
    continuity: "",
    continuation: null,
    scene: null,
    inputs: null,
  };
}

const test = base.extend<{
  propose: (
    shots: object[],
    additions?: object[],
    failure?: RegExp,
  ) => Promise<void>;
}>({
  propose: async ({ page }, use, info) => {
    let plan: object[] = [],
      additions: object[] = [];
    const planner = createServer(async (req, res) => {
      let body = "";
      for await (const part of req) body += part;
      const { shots: current, cast } = JSON.parse(
        JSON.parse(body).messages.at(-1).content,
      );
      const shots = plan.map((s, i) => ({ ...s, id: current[i]?.id ?? null }));
      res.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({ shots, additions }, (_, value) =>
                  value === "$courier" ? (cast?.[0]?.id ?? "missing") : value,
                ),
              },
            },
          ],
        }),
      );
    });
    planner.listen(0, "127.0.0.1");
    await once(planner, "listening");
    const address = planner.address();
    if (!address || typeof address === "string") throw Error("Missing port");
    const generator = await startGenerator(info.outputPath("g"));
    const studio = await startStudio(info.outputPath("p"), generator.url, {
      FILMMAKER_PLANNER_BASE_URL: `http://127.0.0.1:${address.port}/v1`,
    });
    try {
      await page.goto(studio.url);
      await page.getByLabel("Project name").fill("Cyclist");
      await page.getByLabel("Full H3 takes").uncheck();
      await page.getByRole("button", { name: "Create project" }).click();
      await page
        .getByRole("button", { name: "Storyboard", exact: true })
        .click();
      await page.getByLabel("Project workflow").selectOption("");
      await use(async (shots, people = [], failure) => {
        additions = people;
        plan = shots;
        await page.getByRole("button", { name: "Create", exact: true }).click();
        await page
          .getByLabel("Scenario")
          .fill("A cyclist arrives at the station.");
        await page
          .getByRole("button", { name: /^(Plan shots|Propose changes)$/ })
          .press("Enter");
        if (failure)
          await expect(
            page.getByRole("alert").filter({ hasText: failure }),
          ).toBeVisible();
        else await expect(page.getByLabel("Shot changes")).toBeFocused();
      });
    } finally {
      await studio.stop();
      await generator.stop();
      planner.close();
    }
  },
});

test("Unsaved proposal returns to review without accepting the plan", async ({
  page,
  propose,
}) => {
  await propose([shot("Rain falls", "wan-text@1")]);
  const indicator = page.getByRole("button", { name: /Unsaved proposal/ });
  const changes = page.getByLabel("Shot changes");
  await indicator.click();
  await expect(changes).toBeFocused();
  await page.getByRole("button", { name: "Edit brief" }).click();
  await expect(changes).toBeHidden();
  await indicator.press("Enter");
  await expect(changes).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Use this plan" }),
  ).toBeInViewport();
});

test("changing planning workflow keeps a locked shot's inherited workflow", async ({
  page,
  propose,
}) => {
  void propose;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Add first shot").click();
  await page.getByLabel("Render prompt", { exact: true }).fill("Train at dusk");
  await button("Lock shot").click();
  await button("Create").click();
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Planning workflow").selectOption("wan-opening@1");
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.reload();
  await button("Storyboard").click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await expect(page.getByLabel("Planned workflow")).toHaveValue("wan-text@1");
});

test("acceptance saves once, retains corrections after failure and blocks stale replans", async ({
  page,
  propose,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const first = shot("Rain falls", "wan-text@1");
  await propose([first]);
  await expect(button("Storyboard")).toHaveAttribute("aria-current", /./);
  await button("Edit shot 1").click();
  const prompt = page.getByLabel("Shot 1 prompt", { exact: true });
  await prompt.fill("Rain falls at dusk");
  await page.route(
    "**/storyboard",
    (route) =>
      route.fulfill({ status: 500, json: { error: "Disk unavailable" } }),
    { times: 1 },
  );
  await button("Use this plan").click();
  await expect(page.getByRole("alert")).toContainText("Disk unavailable");
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(prompt).toHaveValue("Rain falls at dusk");
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await propose([shot("Snow falls", "wan-text@1")]);
  await button("Edit brief").click();
  await expect(page.getByLabel("Scenario")).toBeFocused();
  await page.getByLabel("Scenario").fill("The storm clears.");
  await button("Storyboard").click();
  await expect(page.getByRole("alert")).toContainText(/out of date/i);
  await expect(button("Use this plan")).toBeDisabled();
  await button("Edit brief").click();
  await button("Propose changes").press("Enter");
  await expect(page.getByLabel("Shot changes")).toBeFocused();
  await expect(button("Use this plan")).toBeEnabled();
  await button("Discard proposal").click();
  await expect(page.getByLabel("Scenario")).toHaveValue("The storm clears.");
  await button("Storyboard").click();
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    "Rain falls at dusk",
  );
});

test("a portrait swap revises the binding even with identical H3 wording", async ({
  page,
  propose,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Manage images").click();
  for (const file of ["rider.jpg", "signal-box.jpg", "approach.jpg"]) {
    await page
      .getByLabel("Import reference")
      .setInputFiles(`examples/cyclist/${file}`);
    await expect(button(file)).toBeVisible();
  }
  await button("Close images").click();
  const rider = (image: string) => ({
    ...shot("Cyclist enters", "h3-ref2va@1"),
    prompt: cyclistPrompt(image, "ref2"),
  });
  const unchanged = shot("Rain falls", "wan-text@1");
  await propose([rider("ref1"), unchanged]);
  await button("Use this plan").press("Enter");
  await propose([rider("ref3"), unchanged]);
  const cards = page.getByLabel("Shot changes").getByRole("listitem");
  const swap = cards.first();
  await expect(swap).toContainText("Revised");
  await expect(swap).not.toContainText("Prompt changed");
  await expect(cards.last()).toContainText("Retained");
  for (const [label, portrait] of [
    ["Previous references", "rider.jpg"],
    ["Proposed references", "approach.jpg"],
  ]) {
    const refs = swap.getByLabel(label);
    await expect(refs).toContainText("1 · Character");
    await expect(refs).toContainText("2 · Setting");
    await expect(refs.getByRole("img").first()).toHaveAccessibleName(portrait);
    await expect(refs.getByRole("img").last()).toHaveAccessibleName(
      "signal-box.jpg",
    );
    await expect
      .poll(() =>
        refs
          .getByRole("img")
          .first()
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
  }
  await button("Discard proposal").press("Enter");
  await button("Storyboard").click();
  await expect(
    page.getByText("Character · rider.jpg", { exact: true }),
  ).toBeVisible();
});

test("planner distinguishes malformed scene names from overlong names", async ({
  propose,
}) => {
  const first = shot("Cyclist stops", "wan-text@1");
  await propose(
    [{ ...first, scene: { id: 1 } }],
    [],
    /Proposed shot 1: Return scene as a short text name or null/,
  );
  await propose(
    [{ ...first, scene: "x".repeat(12001) }],
    [],
    /Proposed shot 1: Scene name exceeds 12000 characters/,
  );
});

test("numbered planner scenes survive acceptance and reload", async ({
  page,
  propose,
}) => {
  await propose([{ ...shot("Cyclist stops", "wan-text@1"), scene: 1 }]);
  await page.getByRole("button", { name: "Use this plan" }).click();
  await expect(page.getByLabel("Storyboard status")).toHaveText(
    "Saved revision 1",
  );
  await page.reload();
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await expect(page.getByLabel("Scene name")).toHaveValue("1");
});

test("moving scenes shows inherited images and adapters, and preserves a lock", async ({
  page,
  propose,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Manage images").click();
  await page
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/signal-box.jpg");
  await expect(button("signal-box.jpg")).toBeVisible();
  await button("Close images").click();
  const cyclist = shot("Cyclist stops");
  const guard = shot("Guard waits", "wan-text@1");
  await propose([{ ...cyclist, scene: "Platform" }, guard]);
  await expect(page.getByLabel("Proposed references")).toContainText(
    /opening image.*generation is off/i,
  );
  await button("Use this plan").click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await page.getByLabel("Edit settings for").selectOption("scene");
  await page.getByLabel("Scene workflow").selectOption("wan-opening@1");
  await page.getByLabel("Reference overrides").selectOption("custom");
  await page
    .getByLabel("Opening image input")
    .selectOption({ label: "signal-box.jpg" });
  await page.getByLabel("LoRA overrides").selectOption("custom");
  await expect(button("Remove LoRA")).toHaveCount(0);
  await page.getByRole("button", { name: /2\. Guard waits/ }).click();
  await button("Lock shot").click();
  await propose([{ ...cyclist, scene: "Street" }, shot("Replace lock")]);
  const cards = page.getByLabel("Shot changes").getByRole("listitem");
  const moved = cards.first();
  await expect(moved).toContainText("Platform → Street");
  await expect(moved).toContainText(/LoRAs.*None.*lightx2v/i);
  await expect(moved.getByLabel("Previous references")).toContainText(
    "signal-box.jpg",
  );
  await expect(moved.getByLabel("Proposed references")).toContainText(
    /opening image.*generation is off/i,
  );
  await expect(cards.last()).toContainText("Locked");
  await expect(cards.last()).toContainText("Guard waits");
  await button("Use this plan").press("Enter");
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 2",
  );
  await page.reload();
  await expect(
    page.getByRole("button", { name: /1\. Street · Cyclist stops/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /2\. Guard waits.*locked/ }),
  ).toBeVisible();
});

test("continuations show a new last frame, a different source or an independent cut without a wording edit", async ({
  page,
  propose,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const lead = shot("Rider arrives", "wan-text@1");
  const next = (
    action: string,
    sourceShot = 1,
    frame: number | "cut-end" = "cut-end",
  ) => ({
    ...shot(action),
    continuation: { sourceShot, frame },
  });
  await propose([lead, next("Brake"), next("Turn"), next("Park")]);
  await page.getByRole("button", { name: "Use this plan" }).click();
  await propose([
    { ...lead, duration: 4 },
    next("Brake"),
    next("Turn", 2, 3),
    shot("Park"),
  ]);
  const changes = page.getByLabel("Shot changes");
  const cards = changes.getByRole("listitem");
  await expect(cards.nth(1)).toContainText("Revised");
  await expect(cards.nth(1)).toContainText(
    /last displayed frame 79.*→.*last displayed frame 63/i,
  );
  await expect(cards.nth(2)).toContainText(
    /Shot 1 · Rider arrives.*selected take.*→.*Shot 2 · Brake.*exact frame 3/i,
  );
  await expect(cards.nth(3)).toContainText(/continuation.*→.*independent cut/i);
  await expect(changes).not.toContainText("Prompt changed");
  await changes.press("End");
  await expect(cards.nth(3)).toBeInViewport();
  expect(await changes.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
    true,
  );
  await page.keyboard.press("Shift+Tab");
  await expect(
    page.getByRole("button", { name: "Discard proposal" }),
  ).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(
    page.getByRole("button", { name: "Use this plan" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /3\. Turn/ }).click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await expect(page.getByLabel("Source frame number (from 0)")).toHaveValue(
    "3",
  );
});

test("a new source prompt affects selected takes downstream and identifies a released pin", async ({
  page,
  propose,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const rider = { ...shot("Rider arrives", "wan-text@1"), duration: 0.5 };
  await propose([rider]);
  await button("Use this plan").click();
  await generateFilm(page);
  await button("Review & export").click();
  await expect(page.getByLabel("Film player")).toBeVisible({ timeout: 60000 });
  const linked = (
    action: string,
    sourceShot: number,
    frame: number | "cut-end" = "cut-end",
  ) => ({
    ...shot(action),
    continuation: { sourceShot, frame },
  });
  const brake = linked("Brake", 1);
  const turn = linked("Turn", 2);
  await propose([rider, brake, turn, linked("Park", 1)]);
  await button("Use this plan").click();
  await page.getByRole("button", { name: /4\. Park/ }).click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  const takes = page.getByRole("combobox", {
    name: "Source take",
    exact: true,
  });
  await takes.focus();
  await expect(takes.getByRole("option", { name: /seed/ })).toHaveCount(1);
  await takes.selectOption({ index: 1 });
  const pin = await takes.inputValue();
  await propose([{ ...rider, duration: 4 }, brake, turn, linked("Park", 1)]);
  const cards = page.getByLabel("Shot changes").getByRole("listitem");
  await expect(cards.nth(1)).toContainText(
    /last displayed frame 7.*→.*last displayed frame 63/i,
  );
  await expect(cards.nth(3)).toContainText(
    /pinned take.*last displayed frame 15/i,
  );
  await button("Discard proposal").press("Enter");
  await propose([
    { ...rider, prompt: "Rider arrives in rain" },
    brake,
    turn,
    linked("Park", 1, 4),
  ]);
  for (const index of [1, 2]) {
    await expect(cards.nth(index)).toContainText("Revised");
    await expect(cards.nth(index)).toContainText(/source inputs changed/i);
  }
  await expect(cards.nth(1)).toContainText(`Selected take ${pin}`);
  await expect(cards.nth(3)).toContainText(`Pinned take ${pin}`);
  await expect(cards.nth(3)).toContainText(/→.*Selected take.*Exact frame 4/);
  await button("Discard proposal").press("Enter");
  await button("Storyboard").click();
  await expect(takes).toHaveValue(pin);
});

test("review a handover, resolve a duplicate name and keep a locked reverse angle", async ({
  page,
  propose,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const field = (name: string) => page.getByLabel(name, { exact: true });
  await button("Cast").click();
  await button("Create film-only character").click();
  await page.getByRole("dialog").getByLabel("Name").fill("Courier");
  await button("Add member").click();
  await button("Close Cast").click();
  const handover = {
    ...shot("Handover", "wan-text@1"),
    cast: [
      {
        memberId: "$courier",
        position: "Left",
        action: "Gives watch",
        costume: "Coat",
      },
      { memberId: "maker", position: "Right", action: "Takes watch" },
    ],
  };
  const maker = {
    id: "maker",
    name: "Watchmaker",
    appearance: "Blue eyes",
    costume: "Apron",
  };
  await propose([handover], [maker]);
  await expect(field("New cast name")).toHaveValue("Watchmaker");
  await button("Discard proposal").click();
  await button("Cast").click();
  await expect(button("Edit Watchmaker")).toHaveCount(0);
  await button("Close Cast").click();
  const reverse = {
    ...shot("Reverse", "wan-text@1"),
    cast: [{ memberId: "duplicate", position: "Right" }],
  };
  await propose(
    [handover, reverse],
    [maker, { ...maker, id: "duplicate", name: "courier" }],
  );
  await expect(button("Use this plan")).toBeDisabled();
  await field("Match courier").selectOption({ label: "Courier" });
  await button("Use this plan").click();
  await expect(field("Storyboard status")).toHaveText("Saved revision 1");
  await page.reload();
  await button("Storyboard").click();
  await expect(field("Courier action")).toHaveValue("Gives watch");
  await expect(field("Courier costume")).toHaveValue("Coat");
  await expect(field("Watchmaker action")).toHaveValue("Takes watch");
  await page.getByRole("button", { name: /^2\. Reverse/ }).click();
  await button("Lock shot").click();
  await propose([
    { ...handover, cast: [] },
    { ...reverse, cast: [] },
  ]);
  await expect(page.getByLabel("Shot changes")).toContainText("Gives watch");
  await button("Use this plan").click();
  await expect(field("Storyboard status")).toHaveText("Saved revision 2");
  await expect(field("Courier position")).toHaveValue("Right");
});
