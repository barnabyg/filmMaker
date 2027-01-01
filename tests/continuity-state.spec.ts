import { once } from "node:events";
import { createServer } from "node:http";
import { expect, test as base, type Page } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";
import { footage } from "./footage.ts";

function fact(
  subject: string,
  attribute: string,
  start = "",
  change = "",
  end = "",
  reason = "",
) {
  return { subject, attribute, start, change, end, reason };
}

function beat(action: string, ...state: ReturnType<typeof fact>[]) {
  return { action, state, duration: 5, profile: "wan-text@1" };
}

type Plan = {
  beats: ReturnType<typeof beat>[];
  groups: unknown[];
  submissions: Awaited<ReturnType<typeof startGenerator>>["submissions"];
};

const test = base.extend<{ plan: Plan }>({
  plan: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("g"));
    const media = footage("green", 5, false);
    for (let i = 1; i <= 4; i++) generator.outputOverrides.set(i, media);
    const plan: Plan = {
      beats: [],
      groups: [],
      submissions: generator.submissions,
    };
    const planner = createServer(async (req, res) => {
      let body = "";
      for await (const part of req) body += part;
      const { stage, beats } = JSON.parse(
        JSON.parse(body).messages.at(-1).content,
      );
      if (stage === "expand") plan.groups.push(beats);
      const result =
        stage === "outline"
          ? { facts: "Dusk", beats: plan.beats }
          : stage === "verify"
            ? { issues: [] }
            : {
                shots: beats.map(
                  ({ action, duration, profile }: ReturnType<typeof beat>) => ({
                    action,
                    duration,
                    profile,
                    prompt: `Wide shot. ${action}.`,
                    subjects: "",
                    sound: "",
                    framing: "Wide",
                    continuity: "Cut",
                    dialogue: "",
                    startState: "",
                    endState: "",
                    inputs: null,
                    continuation: null,
                    scene: null,
                    id: null,
                  }),
                ),
              };
      res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(result) } }],
        }),
      );
    });
    planner.listen(0, "127.0.0.1");
    await once(planner, "listening");
    const address = planner.address();
    if (!address || typeof address === "string") throw Error("Missing port");
    const studio = await startStudio(info.outputPath("p"), generator.url, {
      FILMMAKER_PLANNER_BASE_URL: `http://127.0.0.1:${address.port}/v1`,
    });
    try {
      await page.goto(studio.url);
      await page.getByLabel("Project name").fill("Continuity");
      await page.getByRole("button", { name: "Create project" }).click();
      await page
        .getByRole("button", { name: "Storyboard", exact: true })
        .click();
      await page.getByLabel("Project workflow").selectOption("wan-text@1");
      await page.getByRole("button", { name: "Plan from a brief" }).click();
      await page.getByText("Planning options", { exact: true }).click();
      await use(plan);
    } finally {
      await studio.stop();
      planner.close();
      await generator.stop();
    }
  },
});

async function renderPlan(page: Page) {
  await generateFilm(page);
  await page
    .getByRole("button", { name: "Review & export", exact: true })
    .click();
  const player = page.getByLabel("Film player");
  await expect(player).toBeVisible({ timeout: 60000 });
  await expect
    .poll(() => player.evaluate((e: HTMLVideoElement) => e.duration))
    .toBeCloseTo(20, 1);
}

test("a hat can come off during a shot with only an opening costume", async ({
  page,
  plan,
}) => {
  plan.beats = [
    beat("Maya arrives", fact("Maya", "costume", "red hat")),
    beat("Maya removes the hat", fact("Maya", "costume")),
    beat("A clock ticks"),
    beat("Maya waves", fact("Maya", "costume", "bareheaded")),
  ];
  await page
    .getByLabel("Scenario")
    .fill("Maya arrives, removes the hat, then a clock ticks and Maya waves.");
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await page.getByRole("button", { name: "Use this plan" }).click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await page.reload();
  await page.getByRole("button", { name: /2\. Maya removes/ }).click();
  await page.getByText("Continuity facts", { exact: true }).click();
  await expect(page.getByLabel("Ends as")).toHaveAttribute("placeholder", "");
  await renderPlan(page);
  const prompts = plan.submissions.map((g) => String(g["5"].inputs.text));
  expect(prompts[1]).toContain("Maya removes the hat");
  expect(prompts[1]).toContain("costume starts as red hat.");
  expect(prompts[3]).toContain("costume starts as bareheaded.");
  expect(prompts[3]).not.toContain("red hat");
});

test("cyclist enters across groups", async ({ page, plan }) => {
  plan.beats = [
    beat(
      "Cyclist parks",
      fact("Cyclist", "coat", "ochre"),
      fact("Bicycle", "location", "outside"),
    ),
    beat(
      "Cyclist enters the signal box",
      fact("Cyclist", "location", "outside", "steps over threshold", "inside"),
      fact("Door", "position", "closed", "swings inward", "open"),
    ),
    beat("Lamp lights up", fact("Lamp", "power", "off", "ignites", "lit")),
    beat(
      "Cyclist looks back",
      fact("Cyclist", "eyeline", "towards bicycle"),
      fact("Door", "position"),
      fact("Lamp", "power"),
      fact("Bicycle", "location"),
    ),
  ];
  await page
    .getByLabel("Scenario")
    .fill(
      "A cyclist parks, enters a signal box, lights the lamp and looks back at the bicycle.",
    );
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await page.getByRole("button", { name: "Use this plan" }).click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await page.reload();
  await page.getByRole("button", { name: /4\. Cyclist looks back/ }).click();
  await page.getByText("Continuity facts", { exact: true }).click();
  const location = page.getByRole("group", { name: /Cyclist.*location/i });
  await expect(location.getByLabel("Starts as")).toHaveAttribute(
    "placeholder",
    /inside/,
  );
  await renderPlan(page);
  const prompts = plan.submissions.map((g) => String(g["5"].inputs.text));
  expect(prompts[1]).toMatch(/outside.*steps over threshold.*inside/s);
  expect(prompts[2]).not.toContain("ochre");
  for (const detail of [
    "ochre",
    "inside",
    "towards bicycle",
    "open",
    "lit",
    "outside",
  ]) {
    expect(prompts[3]).toContain(detail);
    expect(JSON.stringify(plan.groups[1])).toContain(detail);
  }
});

test("red box returns", async ({ page, plan }) => {
  const returned = fact("Red box", "owner", "courier");
  plan.beats = [
    beat(
      "Courier arrives",
      fact("Red box", "owner", "courier"),
      fact("Red box", "material", "brass"),
    ),
    beat(
      "Courier hands over the box",
      fact("Red box", "owner", "", "passes to watchmaker", "watchmaker"),
    ),
    beat("Pendulum swings"),
    beat(
      "Courier opens the box",
      returned,
      fact("Courier", "screen direction", "right", "", "", "reverse angle"),
    ),
  ];
  await page
    .getByLabel("Scenario")
    .fill(
      "A courier hands over a red box. A clock swings. The courier opens it.",
    );
  const planButton = page.getByRole("button", { name: "Plan timed beats" });
  await planButton.click();
  await expect(
    page.getByRole("alert").filter({
      hasText: /shot 4.*red box.*owner.*courier.*watchmaker.*shot 2.*reason/i,
    }),
  ).toBeVisible();
  expect(plan.groups).toHaveLength(0);
  returned.reason = "One year later the courier has bought it back";
  await page
    .getByLabel("Scenario")
    .fill(
      "A courier hands over a red box. A clock swings. One year later the courier has bought it back and opens it.",
    );
  await planButton.click();
  const shots = page.getByLabel("Shot changes").getByRole("listitem");
  await expect(shots.nth(1)).toContainText(
    /Opening state.*Red box owner · courier/s,
  );
  await expect(shots.nth(1)).toContainText(
    /Closing state.*Red box owner · watchmaker/s,
  );
  await expect(shots.last()).toContainText(
    /Discontinuity.*One year later the courier has bought it back/s,
  );
  await page.getByRole("button", { name: "Use this plan" }).click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await renderPlan(page);
  expect(plan.submissions[1]["5"].inputs.text).toMatch(
    /courier.*passes to watchmaker/s,
  );
  expect(plan.submissions[3]["5"].inputs.text).toMatch(
    /owner.*courier.*brass/i,
  );
});

test("reordering the handover keeps the last playable cut when ownership conflicts", async ({
  page,
  plan,
}) => {
  plan.beats = [
    beat("Courier arrives", fact("Red box", "owner", "courier")),
    beat(
      "Courier hands over the box",
      fact("Red box", "owner", "courier", "hands it over", "watchmaker"),
    ),
    beat("Watchmaker opens the box", fact("Red box", "owner", "watchmaker")),
    beat("Pendulum swings"),
  ];
  await page
    .getByLabel("Scenario")
    .fill(
      "A courier arrives and hands over a red box. The watchmaker opens it. A pendulum swings.",
    );
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Plan timed beats").click();
  await button("Use this plan").click();
  const status = page.getByLabel("Storyboard status");
  await expect(status).toContainText("Saved revision 1");
  await renderPlan(page);
  const url = new URL(page.url());
  const endpoint = `${url.origin}/api/projects/${url.searchParams.get("project")}/films`;
  const { current } = await (await page.request.get(endpoint)).json();
  await button("Move down").click();
  await button("Save storyboard").click();
  await expect(status).toContainText("Saved revision 2");
  const conflict =
    /shot 2.*red box.*owner.*courier.*watchmaker.*shot 1.*reason/i;
  await expect(page.getByLabel("Workflow check")).toContainText(conflict);
  const { latest } = await (await page.request.get(endpoint)).json();
  expect(latest.id).toBe(current.id);
  const edit = await page.request.post(endpoint, {
    data: { action: "storyboard", cutId: current.id, revision: 2 },
  });
  expect(edit.status()).toBe(400);
  expect((await edit.json()).error).toMatch(conflict);
  await page.reload();
  await button("Review & export").click();
  const player = page.getByLabel("Film player");
  await expect(player).toHaveAttribute("src", `/api/films/${current.id}/media`);
  await player.evaluate((video: HTMLVideoElement) => video.play());
  expect(plan.submissions).toHaveLength(4);
});

test("reverse angle on one shot", async ({ page, plan }) => {
  plan.beats = [
    beat("Cyclist approaches", fact("Cyclist", "screen direction", "right")),
    beat("Cyclist pedals on", fact("Cyclist", "screen direction", "right")),
    beat("Cyclist brakes", fact("Cyclist", "screen direction")),
    beat("Clock ticks"),
  ];
  await page
    .getByLabel("Scenario")
    .fill("A cyclist approaches, pedals on and brakes. A clock ticks.");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Plan timed beats").click();
  await button("Use this plan").click();
  const prompt = page.getByLabel("Render prompt", { exact: true });
  const first = await prompt.inputValue();
  await button("Lock shot").click();
  await page.getByRole("button", { name: /2\. Cyclist pedals/ }).click();
  await prompt.fill(`Low lens. ${await prompt.inputValue()}`);
  await page.getByText("Continuity facts", { exact: true }).click();
  const opening = page.getByLabel("Starts as");
  await opening.fill("left");
  const status = page.getByLabel("Workflow check");
  await expect(status).toContainText(
    /shot 2.*screen direction.*left.*right.*shot 1/i,
  );
  await page.getByLabel("Reason for discontinuity").fill("Reverse angle");
  await expect(status).toContainText(/shot 2.*prompt.*stale/i);
  const update = button("Update continuity in prompt");
  await update.click();
  await expect(prompt).toHaveValue(/^Low lens.*left/s);
  await expect(prompt).not.toHaveValue(/right/);
  await expect(status).toContainText(/shot 3.*prompt.*stale/i);
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 2",
  );
  await page.reload();
  await expect(status).toContainText(/shot 3.*prompt.*stale/i);
  await expect(prompt).toHaveValue(first);
  await expect(prompt).toBeDisabled();
  await page.getByRole("button", { name: /2\. Cyclist pedals/ }).click();
  await expect(page.getByLabel("Reason for discontinuity")).toHaveValue(
    "Reverse angle",
  );
  await expect(prompt).toHaveValue(/^Low lens.*left/s);
  await page.getByRole("button", { name: /3\. Cyclist brakes/ }).click();
  await page.getByText("Continuity facts", { exact: true }).click();
  await update.click();
  await expect(prompt).toHaveValue(/left/);
  await expect(status).toContainText("Workflow ready");
  await button("Create").click();
  await page.getByText("Planning options", { exact: true }).click();
  await button("Plan timed beats").click();
  await button("Use this plan").click();
  await page.getByRole("button", { name: /1\. Cyclist approaches/ }).click();
  await expect(prompt).toHaveValue(first);
  await expect(prompt).toBeDisabled();
  await page.getByRole("button", { name: /2\. Cyclist pedals/ }).click();
  await expect(prompt).toHaveValue(/^Low lens.*left/s);
  await expect(prompt).toBeEditable();
  expect(plan.submissions).toHaveLength(0);
});
