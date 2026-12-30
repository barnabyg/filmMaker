import { createServer } from "node:http";
import { once } from "node:events";
import { test as base, expect, type Page } from "@playwright/test";
import { startStudio } from "./studio.ts";

type Fixture = {
  page: Page;
  submissions: string[];
  requests: Request[];
  reply: (request: Request) => unknown;
};

type Beat = {
  shot: number;
  action: string;
  duration: number;
  profile: string;
  startFrame: number;
  endFrame: number;
};
type Request = {
  instructions: string;
  stage: string;
  correction?: { prompt: string; action: string };
  brief: { scenario: string; runtime: number };
  facts: string;
  beats: Beat[];
  prompts: { prompt: string }[];
};

function proposal(beats: Beat[]) {
  return {
    shots: beats.map(({ action, duration, profile }) => ({
      action,
      duration,
      profile,
      prompt: `On the deck, the captain ${action}.`,
      subjects: "Captain",
      sound: "Wind",
      framing: "Wide",
      continuity: "Cut",
      dialogue: "",
      startState: "On deck",
      endState: "On deck",
      inputs: null,
      continuation: null,
      scene: null,
      id: null,
    })),
  };
}

const test = base.extend<{ brief: Fixture }>({
  brief: async ({ page }, use, info) => {
    const submissions: string[] = [];
    const fixture: Fixture = {
      page,
      submissions,
      requests: [],
      reply: () => ({}),
    };
    const service = createServer(async (req, res) => {
      if (req.url === "/prompt") submissions.push(req.url);
      if (req.url === "/v1/chat/completions") {
        let data = "";
        for await (const chunk of req) data += chunk;
        const request = JSON.parse(JSON.parse(data).messages.at(-1).content);
        fixture.requests.push({
          ...request,
          instructions: JSON.parse(data).messages[0].content,
        });
        const result = fixture.reply(request);
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            choices: [
              {
                finish_reason: result === "truncated" ? "length" : "stop",
                message: {
                  content:
                    result === "truncated"
                      ? JSON.stringify(proposal(request.beats))
                      : JSON.stringify(result),
                },
              },
            ],
          }),
        );
        return;
      }
      res.writeHead(404).end();
    });
    service.listen(0, "127.0.0.1");
    await once(service, "listening");
    const address = service.address();
    if (!address || typeof address === "string") throw Error("No address");
    const url = `http://127.0.0.1:${address.port}`;
    const studio = await startStudio(info.outputPath("library"), url, {
      FILMMAKER_PLANNER_BASE_URL: `${url}/v1`,
    });
    try {
      await page.goto(studio.url);
      await page.getByLabel("Project name").fill("A short film");
      await page.getByLabel("Full H3 takes").uncheck();
      await page.getByRole("button", { name: "Create project" }).click();
      await page
        .getByRole("button", { name: "Storyboard", exact: true })
        .click();
      await page.getByLabel("Project workflow").selectOption("wan-text@1");
      await page.getByRole("button", { name: "Plan from a brief" }).click();
      await page.getByText("Planning options", { exact: true }).click();
      await use(fixture);
    } finally {
      await studio.stop();
      service.close();
    }
  },
});

test("resolve guided runtime from an edit, a clear scenario duration or the default", async ({
  brief: { page, submissions },
}) => {
  const scenario = page.getByLabel("Scenario");
  const runtime = page.getByLabel("Target runtime");
  await scenario.fill("A cyclist pauses for 3 seconds and rides on.");
  await expect(page.getByText(/Guided target.*20 s.*default/i)).toBeVisible();
  await scenario.fill("A cyclist pauses. Make it 40 seconds or 60 seconds.");
  await expect(page.getByText(/Scenario mentions 40 s and 60 s/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Plan timed beats" }),
  ).toBeDisabled();
  await scenario.fill(
    "A 40-second film. A cyclist pauses for 3 seconds and rides on.",
  );
  await expect(page.getByText(/Guided target.*40 s.*scenario/i)).toBeVisible();
  await runtime.fill("20");
  await expect(
    page.getByText(/Guided target.*20 s.*overrides.*40 s/i),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await runtime.fill("30");
  const choices = page.getByRole("group", { name: /Choose either method/ });
  const shots = choices.getByRole("button", { name: "Plan shots" });
  const timed = choices.getByRole("button", { name: "Plan timed beats" });
  await expect(choices).toBeVisible();
  expect(
    await choices.evaluate(
      (group) =>
        group.scrollWidth <= group.clientWidth &&
        group.getBoundingClientRect().right <= innerWidth,
    ),
  ).toBe(true);
  await expect(shots).toBeEnabled();
  await expect(timed).toBeEnabled();
  await expect(shots).toHaveAccessibleDescription(
    /directly.*3,600 seconds.*No new images/,
  );
  await expect(timed).toHaveAccessibleDescription(
    /20–60 seconds.*Enable automatic image generation/,
  );
  await page.getByLabel("Allow automatic image generation").check();
  await expect(timed).toHaveAccessibleDescription(
    /Can generate missing stills/,
  );
  await runtime.fill("90");
  await expect(timed).toBeDisabled();
  await expect(timed).toHaveAccessibleDescription(
    /20–60 seconds.*Use Plan shots instead/,
  );
  await expect(shots).toBeEnabled();
  expect(submissions).toEqual([]);
});

async function saveProposal(page: Page) {
  await page.getByRole("button", { name: "Use this plan" }).click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await page.reload();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
}

test("accept an evidenced paraphrase and repair only the shot with an unsupported claim", async ({
  brief,
}) => {
  const { page, requests } = brief;
  const actions = [
    "stands at the wheel",
    "spots a sail",
    "extends a telescope",
    "sees a ship",
  ];
  brief.reply = ({ stage, beats, correction }) => {
    if (stage === "outline")
      return {
        facts: "Captain in blue",
        beats: actions.map((action) => ({
          action,
          duration: 5,
          profile: "wan-text@1",
          state: [],
        })),
      };
    if (stage === "verify")
      return {
        issues: [],
        coverage: [
          { shot: 1, evidence: "both gloved hands grip the wheel spokes" },
          { shot: 3, evidence: "slides the inner tube out" },
        ],
      };
    const result = proposal(beats);
    if (!correction) {
      for (const [i, beat] of beats.entries()) {
        if (beat.shot === 1)
          result.shots[i].prompt =
            "Behind the helm, both gloved hands grip the wheel spokes.";
        if (beat.shot === 3) {
          // Framing can mention the requirement while the action contradicts it.
          result.shots[i].framing =
            "Close-up as the captain extends a telescope";
          result.shots[i].prompt = "The captain lifts the telescope.";
        }
      }
    }
    return result;
  };
  await page
    .getByLabel("Scenario")
    .fill(
      "A captain at the wheel spots a sail, extends a telescope and sees a ship.",
    );
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("button", { name: "Use this plan" }),
  ).toBeVisible();
  expect(
    requests.filter((r) => r.correction).map((r) => r.beats[0].shot),
  ).toEqual([3]);
});

test("an unsupported replacement cannot change an ordinary timed requirement", async ({
  brief,
}) => {
  const { page, requests } = brief;
  brief.reply = ({ stage, beats }) => {
    if (stage === "outline")
      return {
        facts: "At the quay",
        beats: [
          "sees a rope",
          "pulls the rope",
          "opens a hatch",
          "climbs down",
        ].map((action) => ({
          action,
          duration: 5,
          profile: "wan-text@1",
          state: [],
        })),
      };
    if (stage === "verify")
      return { issues: [{ shot: 2, action: "holds the rope" }] };
    return proposal(beats);
  };
  await page
    .getByLabel("Scenario")
    .fill(
      "A sailor sees a rope, pulls the rope, opens a hatch and climbs down.",
    );
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Shot 2: cite/ }),
  ).toBeVisible({ timeout: 10000 });
  expect(requests.filter((r) => r.correction)).toHaveLength(0);
});

test("repair a short 20 s plan and the missing extension without rewriting the reveal", async ({
  brief,
}) => {
  const { page, requests, submissions } = brief;
  const scenario =
    "A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.";
  brief.reply = ({ stage, beats, prompts }) => {
    if (stage === "outline")
      return {
        facts: "Captain in blue",
        beats: [
          "stands at the helm",
          "notices a sail",
          "raises a brass telescope",
          "sees a second vessel",
        ].map((action) => ({
          action,
          profile: "wan-text@1",
          duration: 4,
          state: [],
        })),
      };
    if (stage === "verify")
      return {
        issues: prompts[2].prompt.includes("extends")
          ? []
          : [
              {
                shot: 3,
                action: "extends a brass telescope",
                kind: "missing",
                evidence: "extends a brass telescope",
                reason: "Lifting does not lengthen the tube.",
              },
            ],
      };
    return proposal(beats);
  };
  await page.getByLabel("Scenario").fill(scenario);
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("region", { name: "Proposed changes" }),
  ).toContainText("extends a brass telescope");
  await saveProposal(page);
  await expect(page.getByText("Total cut length · 20 s")).toBeVisible();
  await page
    .getByRole("button", { name: /3\. extends a brass telescope/ })
    .click();
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    /extends a brass telescope/,
  );
  await expect(
    page.getByRole("button", { name: /4\. sees a second vessel/ }),
  ).toBeVisible();
  expect(
    requests
      .filter((r) => r.stage === "expand")
      .map((r) => r.beats.map((b) => b.shot)),
  ).toEqual([[1, 2, 3], [4], [3]]);
  const check = requests.find((r) => r.stage === "verify");
  expect(check?.brief.scenario).toBe(scenario);
  expect(requests.find((r) => r.stage === "outline")?.instructions).toContain(
    "separate beat for the reveal",
  );
  expect(requests.find((r) => r.stage === "expand")?.instructions).toContain(
    "out of earlier backgrounds",
  );
  expect(check?.instructions).toContain("premature reveal");
  expect(check?.prompts[2].prompt).toContain("raises a brass telescope");
  expect(
    requests.filter((r) => r.stage === "expand").at(-1)?.correction,
  ).toMatchObject({
    prompt: "On the deck, the captain raises a brass telescope.",
    action: "extends a brass telescope",
  });
  expect(submissions).toEqual([]);
});

test("fit a 40 s film across H3 groups and repair an action present only in the summary", async ({
  brief,
}) => {
  const { page, requests, submissions } = brief;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Storyboard").click();
  await page.getByLabel("Project workflow").selectOption("h3-ref2va@1");
  await button("Manage images").click();
  await page.getByLabel("Import reference").setInputFiles({
    name: "rider.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPSkAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(button("rider.png")).toBeVisible();
  await button("Close images").click();
  await button("Render").click();
  const rate = page.getByLabel("Film frame rate");
  if (!(await rate.isVisible()))
    await page.getByText("Film format", { exact: true }).click();
  await rate.fill("24");
  await button("Create").click();
  const actions = [
    "parks outside",
    "enters the signal box",
    "lights the lamp",
    "looks back at the bicycle",
  ];
  let omit = true;
  brief.reply = ({ stage, beats }) => {
    if (stage === "outline")
      return {
        facts: "Yellow coat",
        beats: actions.map((action, i) => ({
          action,
          state: [
            {
              subject: "Cyclist",
              attribute: "location",
              start: i === 0 ? "outside" : "",
              change: i === 1 ? action : "",
              end: i === 1 ? "inside" : "",
              reason: "",
            },
          ],
          profile: "h3-ref2va@1",
          duration: 9,
        })),
      };
    if (stage === "verify") return { issues: [] };
    return {
      shots: proposal(beats).shots.map((shot, i) => {
        let action = shot.action;
        if (beats[i].shot === 2 && omit) {
          action = "backs out of the door";
          omit = false;
        }
        return {
          ...shot,
          prompt: {
            references: [
              {
                imageId: "ref1",
                role: "Character",
                description: "cyclist",
                retention: "fully_preserved",
                preserve: "Keep the coat.",
              },
            ],
            summary: `<Subject 1> ${shot.action}.`,
            description: `<Subject 1> ${action}.`,
            style: "Realism",
            soundscape: "Wind",
            music: "None",
          },
        };
      }),
    };
  };
  await page
    .getByLabel("Scenario")
    .fill(
      "40 s. A cyclist parks outside the signal box, enters, lights the lamp and looks back at the bicycle.",
    );
  await button("Plan timed beats").click();
  await expect(
    page.getByRole("region", { name: "Proposed changes" }),
  ).toContainText("target 40 s");
  await saveProposal(page);
  await expect(page.getByText("Total cut length · 40 s")).toBeVisible();
  await page.getByRole("button", { name: /2\. enters the signal box/ }).click();
  await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
    /\[Shot 1\] .*?\bwide\b.*?<Subject 1> enters the signal box.*outside.*inside\.[\r\n]+rider\.png, <Subject 1> in <Picture 1>\.[\r\n]+overall_soundscape:/is,
  );
  const groups = requests.filter((r) => r.stage === "expand");
  expect(groups.map((r) => r.beats.map((b) => b.shot))).toEqual([
    [1, 2, 3],
    [4],
    [2],
  ]);
  expect(groups[1].facts).toBe("Yellow coat");
  for (const request of requests)
    expect(request.instructions).not.toMatch(
      /separate beat for the reveal|frame the observer|premature reveal/i,
    );
  expect(groups[1].beats[0]).toMatchObject({
    duration: 13,
    startFrame: 648,
    endFrame: 960,
  });
  await button("Create").click();
  await expect(page.getByLabel("Target runtime")).toHaveValue("40");
  expect(submissions).toEqual([]);
});

test("retry only a truncated group in a one-minute film and stop on impossible locks", async ({
  brief,
}) => {
  const { page, requests, submissions } = brief;
  const actions = [
    "arrives",
    "knocks",
    "greets the watchmaker",
    "offers a red box",
    "hands over the box",
    "nods",
    "leaves",
    "is gone",
    "surveys the box",
    "opens it",
    "hears ticking",
    "finds a watch",
  ];
  let truncate = true;
  brief.reply = ({ stage, beats }) => {
    if (stage === "outline")
      return {
        facts: "Red box",
        beats: actions.map((action) => ({
          action,
          state: [],
          profile: "wan-text@1",
          duration: 5,
        })),
      };
    if (stage === "verify") return { issues: [] };
    if (beats[0].shot === 4 && truncate) {
      truncate = false;
      return "truncated";
    }
    return proposal(beats);
  };
  const plan = page.getByRole("button", { name: "Plan timed beats" });
  await page
    .getByLabel("Scenario")
    .fill(
      "A one-minute film. A courier hands the watchmaker a red box and leaves. The watchmaker opens it and finds a ticking watch.",
    );
  await plan.click();
  await expect(
    page.getByRole("region", { name: "Proposed changes" }),
  ).toContainText("target 60 s");
  await saveProposal(page);
  await expect(page.getByText("Total cut length · 60 s")).toBeVisible();
  expect(
    requests.filter((r) => r.stage === "expand").map((r) => r.beats[0].shot),
  ).toEqual([1, 4, 4, 7, 10]);
  for (let i = 1; i <= 5; i++)
    await page.getByLabel(`Include shot ${i} in batch`).check();
  await page
    .getByRole("button", { name: "Lock selected shots", exact: true })
    .click();
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Target runtime").fill("90");
  await expect(plan).toHaveAccessibleDescription(/Use Propose changes instead/);
  await page.getByLabel("Target runtime").fill("20");
  const before = requests.length;
  await plan.click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /locked shots.*25 s.*20 s.*unlock/i }),
  ).toBeVisible();
  expect(requests).toHaveLength(before);
  expect(submissions).toEqual([]);
});

test("a locked action conflict blocks a replan before any unlocked repairs", async ({
  brief,
}) => {
  const { page, requests, submissions } = brief;
  const actions = [
    "spots a sail",
    "extends a telescope",
    "looks through the lens",
    "sees a ship",
  ];
  let edited = false;
  brief.reply = ({ stage, beats }) => {
    if (stage === "outline")
      return {
        facts: "Captain",
        beats: actions.map((action) => ({
          action,
          state: [],
          profile: "wan-text@1",
          duration: 5,
        })),
      };
    if (stage === "verify")
      return {
        issues: edited
          ? [
              {
                shot: 1,
                action: "spots a flag",
                kind: "missing",
                evidence: "spots a flag",
                reason: "The wrong clue appears.",
              },
              {
                shot: 2,
                action: "lowers a telescope",
                kind: "missing",
                evidence: "lowers a telescope",
                reason: "The object should be lowered.",
              },
            ]
          : [],
      };
    return proposal(beats);
  };
  const scenario = page.getByLabel("Scenario");
  const plan = page.getByRole("button", { name: "Plan timed beats" });
  await scenario.fill(
    "The captain spots a sail, extends a telescope, looks through it and sees a ship.",
  );
  await plan.click();
  await saveProposal(page);
  await page.getByRole("button", { name: /2\. extends a telescope/ }).click();
  await page.getByRole("button", { name: "Lock shot", exact: true }).click();
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByText("Planning options", { exact: true }).click();
  edited = true;
  await scenario.fill(
    "The captain spots a flag, lowers a telescope and sees a ship.",
  );
  const before = requests.length;
  await plan.click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /Shot 2.*lowers a telescope.*Unlock/i }),
  ).toBeVisible();
  expect(
    requests
      .slice(before)
      .filter((r) => r.stage === "expand")
      .map((r) => r.beats.map((b) => b.shot)),
  ).toEqual([[1], [3, 4]]);
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /2\. extends a telescope.*locked/ }),
  ).toBeVisible();
  expect(submissions).toEqual([]);
});
