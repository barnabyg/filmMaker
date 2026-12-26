import { once } from "node:events";
import { createServer } from "node:http";
import path from "node:path";
import { expect, test as base } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio, generateFilm } from "./studio.ts";
import { footage } from "./footage.ts";
import { playFilm } from "./cyclist.ts";

type Request = {
  stage: string;
  beats: { action: string; profile: string; duration: number }[];
};

const test = base.extend<{
  studio: {
    generator: Awaited<ReturnType<typeof startGenerator>>;
    reply: (request: Request) => unknown;
  };
}>({
  studio: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("generator"));
    const studio = { generator, reply: (_request: Request): unknown => ({}) };
    const planner = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      const context = JSON.parse(JSON.parse(body).messages.at(-1).content);
      const content = JSON.stringify(studio.reply(context));
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
    planner.listen(0, "127.0.0.1");
    await once(planner, "listening");
    const addr = planner.address();
    if (!addr || typeof addr === "string") throw Error("Missing address");
    const app = await startStudio(info.outputPath("library"), generator.url, {
      FILMMAKER_PLANNER_BASE_URL: `http://127.0.0.1:${addr.port}/v1`,
    });
    try {
      await page.goto(app.url);
      await page.getByLabel("Project name").fill("Delivery");
      await page.getByRole("button", { name: "Create project" }).click();
      await page.getByRole("button", { name: "Open library" }).click();
      await page
        .getByLabel("Import reference")
        .setInputFiles(path.resolve("examples/cyclist/signal-box.jpg"));
      await expect(page.getByLabel("Reference name")).toHaveValue(
        "signal-box.jpg",
      );
      await page.getByRole("button", { name: "Close library" }).click();
      await use(studio);
    } finally {
      await app.stop();
      await generator.stop();
      planner.close();
    }
  },
});

test("a silent Wan workflow cannot deliver the courier's quoted line", async ({
  page,
  studio,
}) => {
  await page.getByLabel("Project workflow").selectOption("wan-text@1");
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill("A courier tells a watchmaker “This is yours,” then leaves.");
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /This is yours,.*silent.*H3/i }),
  ).toBeVisible();
  expect(studio.generator.submissions).toEqual([]);
});

const actions = [
  "unlocks the door",
  "hands over the box",
  "leaves",
  "opens the box",
];
const deliveries = [
  {
    line: 1,
    shot: 1,
    speaker: "Courier",
    language: "English",
    offScreen: false,
  },
  {
    line: 2,
    shot: 2,
    speaker: "Courier",
    language: "English",
    offScreen: false,
  },
  {
    line: 3,
    shot: 3,
    speaker: "Watchmaker",
    language: "French",
    offScreen: true,
  },
];
function propose({ stage, beats }: Request) {
  if (stage === "outline")
    return {
      facts: "Delivery at dusk",
      deliveries,
      beats: actions.map((action, i) => ({
        state:
          i === 1 || i === 3
            ? [
                {
                  subject: "Box",
                  attribute: "owner",
                  start: i === 1 ? "courier" : "",
                  change: i === 1 ? "changes hands" : "",
                  end: i === 1 ? "watchmaker" : "",
                  reason: "",
                },
              ]
            : [],
        action,
        duration: 5,
        profile: i === 0 ? "wan-text@1" : "h3-ref2va@1",
        ambience: i === 1 ? "Soft rain" : "",
        silence: i === 0 || i === 3,
      })),
    };
  if (stage === "verify") return { issues: [] };
  return {
    shots: beats.map(({ action, profile, duration }) => ({
      action,
      profile,
      duration,
      subjects: "The courier",
      sound: "Footsteps",
      framing: "Wide",
      continuity: "Cut",
      dialogue: "",
      startState: "Dusk",
      endState: "Dusk",
      inputs: null,
      continuation: null,
      scene: null,
      id: null,
      prompt:
        profile === "wan-text@1"
          ? action
          : {
              references: [
                {
                  imageId: "ref1",
                  role: "Setting",
                  description: "a workshop",
                  retention: "fully_preserved",
                  preserve: "Keep the window.",
                },
              ],
              style: "Realism",
              summary: "Delivery at <Subject 1>.",
              description: `At <Subject 1> the courier ${action}.`,
              soundscape: "Footsteps",
              music: "Strings",
            },
    })),
  };
}

test("repair a Wan assignment, retain repeats and an off-screen speaker across a replan and submit timed speech", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  studio.reply = propose;
  await page.getByLabel("Project workflow").selectOption("");
  await button("Plan from a brief").click();
  await page
    .getByLabel("Scenario")
    .fill(
      'In soft rain, a courier tells a watchmaker “This is yours,” then repeats "This is yours," and leaves. The watchmaker replies off screen. End in complete silence.',
    );
  await page
    .getByLabel("Supplied dialogue")
    .fill("Watchmaker [French]: Merci beaucoup !");
  for (let revision = 1; revision <= 2; revision++) {
    if (revision === 2)
      studio.reply = (request) => {
        const result = propose(request);
        if (result.deliveries)
          result.deliveries = result.deliveries.map((d) => ({
            ...d,
            language: "German",
            speaker: "Visitor",
            offScreen: false,
          }));
        return result;
      };
    await button("Plan timed beats").click();
    const review = page.getByRole("region", { name: "Proposed changes" });
    await expect(review).toContainText(
      /Shot 2.*0.25–1.45 s.*Courier.*This is yours,/,
    );
    await expect(review).toContainText(
      /Shot 2.*1.7–2.9 s.*Courier.*This is yours,/,
    );
    await expect(review).toContainText(
      /Shot 3.*off.screen.*French.*Merci beaucoup !/,
    );
    await expect(review.getByRole("alert")).toHaveCount(0);
    await button("Apply proposal").click();
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      `Saved revision ${revision}`,
    );
    await page.reload();
    if (revision === 1) await button("Brief").click();
  }
  const { generator } = studio;
  for (let i = 1; i <= 4; i++)
    generator.outputOverrides.set(
      i,
      footage("blue", i === 2 ? 10 : 5, i !== 1),
    );
  await generateFilm(page);
  await expect
    .poll(() => generator.submissions.length, { timeout: 60000 })
    .toBe(4);
  const [wan, first, second, last] = generator.submissions;
  expect(wan["5"].inputs.text).not.toContain("This is yours");
  const speech = String(first["136"].inputs.prompt);
  expect(speech.split("overall_soundscape:")[0]).toContain(
    "Box owner starts as courier, changes hands, ends as watchmaker.",
  );
  expect(last["136"].inputs.prompt).toMatch(
    /Box owner is watchmaker\.\s+overall_soundscape:/,
  );
  expect(speech.match(/<d>\[English\] This is yours,<\/d>/g)).toHaveLength(2);
  expect(speech).toMatch(/Courier \(S1\).*0.25.*1.45.*<d>/);
  expect(second["136"].inputs.prompt).toMatch(
    /Watchmaker \(S2\).*off.screen.*<d>\[French\] Merci beaucoup !<\/d>/,
  );
  expect(last["136"].inputs.prompt).not.toContain("<d>");
  for (const graph of [first, second]) {
    const sound = String(graph["136"].inputs.prompt).split(
      "overall_soundscape:",
    )[1];
    expect(sound).toMatch(/Soft rain.*Footsteps/);
    expect(sound).toContain("non_diegetic_music: Strings");
    expect(sound).not.toMatch(/This is yours|Merci|<d>|Box owner/);
  }
  expect(last["136"].inputs.prompt).toMatch(
    /overall_soundscape: .*silence.*\s+non_diegetic_music: None/i,
  );
  expect(last["136"].inputs.prompt).not.toMatch(/Footsteps|Strings|rain/);
  await playFilm(page);
  await page.getByLabel("Review shot").selectOption({ index: 1 });
  await page.getByLabel("Source offset (frames)").fill("16");
  await button("Apply source offset").click();
  await expect(
    page.getByText(/Shot 2.*This is yours,.*0.25–1.45.*selected interval/),
  ).toBeVisible();
  await page.getByLabel("Trim end (frames)").fill("48");
  await button("Apply trims").click();
  await expect(
    page.getByText(/Shot 2.*This is yours,.*1.7–2.9.*selected interval/),
  ).toBeVisible();
  expect(generator.submissions).toHaveLength(4);
});

test("a reloaded plan rejects a prompt that drops the repeated line before rendering", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  studio.reply = propose;
  await page.getByLabel("Project workflow").selectOption("");
  await button("Plan from a brief").click();
  await page
    .getByLabel("Scenario")
    .fill("A courier repeats “Mine!” “Mine!” A voice replies “No.”");
  await button("Plan timed beats").click();
  await button("Apply proposal").click();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await page.reload();
  await page.getByRole("button", { name: /2\. hands over/ }).click();
  const prompt = page.getByLabel("Render prompt", { exact: true });
  await prompt.fill((await prompt.inputValue()).replace("Mine!", "Ours!"));
  await button("Check storyboard").click();
  await expect(page.getByText(/Shot 2.*prompt.*Mine!/i).first()).toBeVisible();
  await button("Generate").click();
  await expect(button("Generate film")).toBeDisabled();
  expect(studio.generator.submissions).toEqual([]);
});

test("repair speech leaking into effects before showing a proposal", async ({
  page,
  studio,
}) => {
  let leak = true;
  studio.reply = (request) => {
    const response = propose(request);
    const prompt = response.shots?.[1]?.prompt;
    if (leak && prompt && typeof prompt !== "string") {
      prompt.soundscape = "Footsteps and <d>[English] Take it.</d>";
      leak = false;
    }
    return response;
  };
  await page.getByLabel("Project workflow").selectOption("");
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "The courier says “Take it.” “Please.” The watchmaker replies “Merci.”",
    );
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  const review = page.getByRole("region", { name: "Proposed changes" });
  await expect(review).toContainText(/Shot 2.*Courier.*Take it\./);
  await review.getByRole("button", { name: /Shot 2 render prompt/ }).click();
  const prompt = review.getByLabel("Proposed prompt");
  await expect(prompt).toContainText("<d>[English] Take it.</d>");
  await expect(prompt).not.toContainText(/overall_soundscape:.*Take it/);
});

test("a locked performance survives replanning and blocks a conflicting line", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  studio.reply = propose;
  await page.getByLabel("Project workflow").selectOption("");
  await button("Plan from a brief").click();
  const scenario = page.getByLabel("Scenario");
  await scenario.fill(
    "The courier says “Take it.” “Please.” The watchmaker replies “Merci.”",
  );
  await button("Plan timed beats").click();
  await button("Apply proposal").click();
  await page.getByRole("button", { name: /2\. hands over/ }).click();
  await button("Lock shot").click();
  await button("Brief").click();
  await button("Plan timed beats").click();
  await expect(
    page.getByRole("region", { name: "Proposed changes" }),
  ).toContainText(/Shot 2.*Courier.*Take it\./);
  await button("Discard proposal").click();
  await scenario.fill(
    "The courier says “Keep it.” “Please.” The watchmaker replies “Merci.”",
  );
  await button("Plan timed beats").click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /Shot 2.*locked.*Take it.*Unlock/i }),
  ).toBeVisible();
  expect(studio.generator.submissions).toEqual([]);
});

test("single quotes keep contractions and punctuation intact", async ({
  page,
  studio,
}) => {
  studio.reply = (request) => {
    const result = propose(request);
    for (const shot of result.shots ?? [])
      if (typeof shot.prompt !== "string") shot.prompt.music = "None";
    return result;
  };
  await page.getByLabel("Project workflow").selectOption("");
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "The courier says 'It's yours.' ‘I don’t want it: take it.’ The watchmaker whispers “No”",
    );
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  const review = page.getByRole("region", { name: "Proposed changes" });
  await expect(review).toContainText("It's yours.");
  await expect(review).toContainText("I don’t want it: take it.");
  await expect(review).toContainText("“No”");
});

test("warn about unplanned silence next to a speaking shot and repair an unassigned line", async ({
  page,
  studio,
}) => {
  studio.reply = (request) => {
    const result = propose(request);
    if (result.deliveries) {
      result.deliveries = result.deliveries.map((d) => ({
        ...d,
        shot: d.line === 1 ? 0 : d.shot,
      }));
      result.beats[0].silence = false;
    }
    return result;
  };
  await page.getByLabel("Project workflow").selectOption("");
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "The courier says “Take it.” “Please.” The watchmaker replies “Merci.”",
    );
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  const review = page.getByRole("region", { name: "Proposed changes" });
  await expect(review).toContainText(/Shot 2.*Courier.*Take it\./);
  await expect(review.getByRole("alert")).toContainText(
    /Shot 1.*silent.*ambience/,
  );
});

test("a line that fits the generated take but exceeds every visible interval stops planning", async ({
  page,
  studio,
}) => {
  studio.reply = propose;
  await page.getByLabel("Project workflow").selectOption("");
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "A courier says “I brought this package to your shop as soon as I possibly could.” “Here.” The watchmaker replies “Merci.”",
    );
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /Line 1.*I brought.*5\.45 s.*5 s.*visible/i }),
  ).toBeVisible();
  expect(studio.generator.submissions).toEqual([]);
});
