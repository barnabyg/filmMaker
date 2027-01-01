import { longDescription, promptViewports } from "./long-prompt.ts";
import { cyclistPrompt } from "./h3-draft.ts";
import { createServer } from "node:http";
import { once } from "node:events";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";
async function bounds(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw Error(`Missing bounds for ${locator}`);
  return box;
}

async function importReferences(page: Page) {
  await page.getByRole("button", { name: "Manage images" }).click();
  for (const name of ["rider.png", "station.png"]) {
    await page.getByLabel("Import reference").setInputFiles({
      name,
      mimeType: "image/png",
      buffer: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPSkAAAAASUVORK5CYII=",
        "base64",
      ),
    });
    await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: "Close images" }).click();
}
const line =
  "I have crossed the river and the lights are finally coming on inside the station";
const actions = [
  "Pedal past the gate",
  "Brake beside the station",
  "Step into the waiting room",
];
const shots = actions.map((action, i) => ({
  action,
  profile: i === 2 ? "h3-ref2va@1" : "wan-opening@1",
  duration: i === 2 ? 10 : 5,
  prompt: action,
  subjects: "Cyclist in yellow",
  framing: i === 2 ? "Wide interior" : "Tracking shot",
  sound: "Brakes squeak",
  startState: "Outside",
  endState: "Inside",
  continuity: [
    "Cut",
    "Continue from shot 1 ending frame",
    "Use rider portrait and station interior references",
  ][i],
  dialogue: i === 0 ? line : "",
}));
test("review the cyclist proposal, keep a locked shot and catch an invalid replan before saving", async ({
  page,
}, info) => {
  let calls = 0;
  let response: "invalid" | "long" | "normal" | "reduced" | "wrongWorkflow" =
    "wrongWorkflow";
  const planner = createServer(async (req, res) => {
    let request = "";
    for await (const chunk of req) request += chunk;
    const payload = JSON.parse(request);
    const context = JSON.parse(payload.messages.at(-1).content);
    if (
      req.url !== "/v1/chat/completions" ||
      !context.brief.scenario.includes("cyclist") ||
      (response === "wrongWorkflow"
        ? context.defaults?.profile !== "h3-ref2va@1" ||
          context.profiles.length !== 1 ||
          context.profiles[0].id !== "h3-ref2va@1"
        : context.profiles.length !== 3) ||
      context.references.length !== 2 ||
      context.references[0].id !== "ref1"
    ) {
      res.writeHead(400).end();
      return;
    }
    calls++;
    const ready = shots.map((s, i) => ({
      ...s,
      prompt: i === 2 ? cyclistPrompt("ref1", "ref2") : s.action,
      inputs:
        i === 2
          ? null
          : {
              references:
                i === 0
                  ? [
                      {
                        role: "Opening image",
                        imageId: context.references[0].id,
                      },
                    ]
                  : [],
            },
      continuation: i === 1 ? { sourceShot: 1, frame: "cut-end" } : null,
    }));
    const proposal =
      response === "wrongWorkflow"
        ? [context.repair ? ready[2] : ready[0]]
        : response === "invalid"
          ? ready.map((s) => ({ ...s, duration: 9 }))
          : response === "long"
            ? Array.from({ length: 30 }, (_, i) => ({
                ...ready[0],
                action: `Cyclist at mile ${i === 1 ? 1 : i + 1}`,
                ...((i === 2 || i === 3) && {
                  action: "",
                  prompt:
                    i === 2 ? "Go" : "A distant train approaches. ".repeat(100),
                }),
                ...(i < 2 && {
                  profile: "h3-ref2va@1",
                  inputs: null,
                  prompt: {
                    ...cyclistPrompt("ref1", "ref2"),
                    ...(i === 1 && { description: longDescription }),
                  },
                }),
                dialogue: i === 29 ? "The last line." : "",
              }))
            : response === "reduced"
              ? [{ ...ready[2], id: context.shots[2].id, action: "" }]
              : !context.shots.length
                ? ready
                : ready.map((s, i) => ({
                    ...s,
                    id: context.shots[i].id,
                    ...(i === 2 && {
                      prompt: {
                        ...cyclistPrompt("ref1", "ref2"),
                        description: longDescription,
                      },
                    }),
                    action:
                      i === 0
                        ? "Replace locked action"
                        : i === 1
                          ? "Coast to the door"
                          : s.action,
                    duration: i === 1 && !context.repair ? 9 : s.duration,
                  }));
    res.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        choices: [
          { message: { content: JSON.stringify({ shots: proposal }) } },
        ],
      }),
    );
  });
  planner.listen(0, "127.0.0.1");
  await once(planner, "listening");
  const addr = planner.address();
  if (!addr || typeof addr === "string") throw new Error("No planner address");
  const generator = await startGenerator(info.outputPath("generator"));
  const studio = await startStudio(info.outputPath("library"), generator.url, {
    FILMMAKER_PLANNER_BASE_URL: `http://127.0.0.1:${addr.port}/v1`,
  });
  try {
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Cyclist");
    await page.getByLabel("Full H3 takes").uncheck();
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await importReferences(page);
    const submissions: string[] = [];
    page.on("request", (req) => {
      if (
        req.method() === "POST" &&
        /\/(storyboard|films|takes)$/.test(req.url())
      )
        submissions.push(req.url());
    });
    await page
      .getByRole("button", { name: "Plan from a brief" })
      .press("Enter");
    await expect(page.getByLabel("Scenario")).toBeFocused();
    await page
      .getByLabel("Scenario")
      .fill(
        "A cyclist brakes outside a station, says “" +
          line +
          "”, then enters the waiting room.",
      );
    await page.getByLabel("Target runtime").fill("20");
    await page.getByText("Planning options", { exact: true }).click();
    await page.getByLabel("Visual style").fill("Night photography");
    expect(calls).toBe(0);
    const plan = page.getByRole("button", {
      name: /^(Plan shots|Propose changes)$/,
    });
    await plan.click();
    await expect(
      page.getByRole("region", { name: "Proposed changes" }),
    ).toContainText("MiniMax H3");
    await page.getByRole("button", { name: "Discard proposal" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page.getByLabel("Project workflow").selectOption("");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    response = "invalid";
    await plan.press("Enter");
    const failure = page.getByRole("alert").filter({ hasText: /Shot 1/i });
    await expect(failure).toContainText(/duration/i);
    await expect(failure).toContainText("Plan shots");
    await expect(failure).toBeInViewport();
    await expect(page.getByLabel("Scenario")).toHaveValue(/cyclist brakes/);
    await expect(plan).toBeFocused();
    response = "long";
    await plan.press("Enter");
    const review = page.getByRole("region", { name: "Proposed changes" });
    const changes = review.getByRole("region", { name: "Shot changes" });
    const apply = review.getByRole("button", { name: "Use this plan" });
    const discard = review.getByRole("button", { name: "Discard proposal" });
    await expect(changes).toBeFocused();
    for (const { width, height } of promptViewports) {
      await page.setViewportSize({ width, height });
      await test.step(String(width), async () => {
        if (width < 960) await review.scrollIntoViewIfNeeded();
        await changes.press("Home");
        // A heading can enter view before Chromium finishes its keyboard scroll.
        await expect(changes).toHaveJSProperty("scrollTop", 0);
        await expect(
          review.getByText(/Shot 1 · Cyclist at mile 1$/),
        ).toBeInViewport();
        const cards = changes.getByRole("listitem");
        await expect(cards.nth(2)).toContainText("Shot 3 · Go");
        expect((await bounds(cards.nth(3))).height).toEqual(
          (await bounds(cards.nth(2))).height,
        );
        const short = cards.nth(0);
        const long = cards.nth(1);
        const toggle = long.getByRole("button", {
          name: /Shot 2 render prompt/i,
        });
        await expect(toggle).toHaveAttribute("aria-expanded", "false");
        await expect(toggle).toHaveText(/4\d\d words/);
        await expect(long).toContainText("5 s");
        await expect(long.getByText(/Ready now/)).toBeHidden();
        expect(
          Math.abs((await bounds(short)).height - (await bounds(long)).height),
        ).toBeLessThan(24);
        await toggle.press("Enter");
        await expect(toggle).toBeFocused();
        await expect(toggle).toHaveAttribute("aria-expanded", "true");
        const text = long.getByText(/Ready now/);
        expect(await text.innerText()).toContain(
          `${longDescription}\nrider.png, <Subject 1> in <Picture 1>.\n\noverall_soundscape:`,
        );
        expect((await bounds(text)).width).toBeGreaterThan(
          (await bounds(long)).width * 0.85,
        );
        for (const area of [changes, text])
          expect(
            await area.evaluate((el) => el.scrollWidth <= el.clientWidth),
          ).toBe(true);
        await toggle.press("Space");
        await expect(text).toBeHidden();
        const expand = review.getByRole("button", {
          name: "Expand all prompts",
        });
        const collapse = review.getByRole("button", {
          name: "Collapse all prompts",
        });
        await expect(expand).toBeVisible();
        // The prompt controls can be visible while the next row is below the fold.
        if (width === 390)
          await expand.evaluate((button) =>
            button.scrollIntoView({ block: "end" }),
          );
        await expand.press("Enter");
        await expect(
          changes.getByRole("button", { expanded: true }),
        ).toHaveCount(30);
        await expect(text).toBeVisible();
        await expect(apply).toBeInViewport({ ratio: 1 });
        if (width === 390)
          await collapse.evaluate((button) =>
            button.scrollIntoView({ block: "end" }),
          );
        await collapse.press("Space");
        await expect(
          changes.getByRole("button", { expanded: false }),
        ).toHaveCount(30);
        await expect(text).toBeHidden();
        await expect(apply).toBeInViewport({ ratio: 1 });
        await changes.press("End");
        // Chromium rounds clientHeight and scrollHeight independently. Check
        // the last content and actions are fully visible as well as the offset.
        await expect
          .poll(() =>
            changes.evaluate(
              (el) => el.scrollHeight - el.clientHeight - el.scrollTop,
            ),
          )
          .toBeLessThanOrEqual(1);
        await expect(review.getByText(/Unassigned dialogue/)).toBeInViewport({
          ratio: 1,
        });
        await expect(discard).toBeInViewport({ ratio: 1 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
        if (width >= 1366)
          expect(
            await page.evaluate(() => document.documentElement.scrollHeight),
          ).toBe(height);
      });
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.keyboard.press("Tab");
    const addition = changes.getByText(/Proposed cast addition/);
    await expect(addition).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(changes.getByRole("button").first()).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(addition).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(discard).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(apply).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(discard).toBeFocused();
    await review
      .getByRole("button", { name: "Expand all prompts" })
      .press("Enter");
    await discard.press("Enter");
    await expect(plan).toBeFocused();
    response = "normal";
    await plan.press("Enter");
    await expect(review).toContainText("Pedal past the gate");
    await expect(changes.getByRole("button", { expanded: false })).toHaveCount(
      3,
    );
    await expect(review).toContainText("Continue from shot 1 ending frame");
    await expect(review).toContainText(
      "Use rider portrait and station interior references",
    );
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await expect(review).toBeVisible();
    await page
      .getByRole("button", { name: "Review & export", exact: true })
      .click();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    const generate = page.getByRole("button", { name: "Render final now" });
    await expect(generate).toBeDisabled();
    await expect(generate).toHaveAccessibleDescription(/apply or discard/i);
    await page.getByRole("button", { name: "Review proposal" }).press("Enter");
    await expect(review).toBeVisible();
    await expect(review).toContainText("Shot 1 dialogue");
    await expect(changes).toBeFocused();
    await review
      .getByRole("button", { name: "Expand all prompts" })
      .press("Space");
    await apply.press("Enter");
    await expect(
      page.getByLabel("Render prompt", { exact: true }),
    ).toBeFocused();
    await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
      actions[0],
    );
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    expect(submissions).toEqual([expect.stringMatching(/\/storyboard$/)]);
    await expect(page.getByText("Total cut length · 20 s")).toBeVisible();
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    await expect(page.getByLabel("Shot dialogue")).toHaveValue(line);
    await page.getByRole("button", { name: "Lock shot", exact: true }).click();
    await page
      .getByRole("button", { name: "Save storyboard", exact: true })
      .click();
    await expect(
      page.getByRole("status", { name: "Storyboard status" }),
    ).toHaveText(/Saved revision 2/);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await page.getByRole("button", { name: "Propose changes" }).click();
    await expect(review).toContainText("Pedal past the gate");
    await expect(review).not.toContainText("Replace locked action");
    await expect(review).toContainText("Coast to the door");
    await expect(review).not.toContainText("Shot 2: Duration");
    for (const { width, height } of promptViewports) {
      await page.setViewportSize({ width, height });
      const cards = changes.getByRole("listitem");
      await expect(cards.first()).toContainText("Locked");
      await expect(cards.first()).toContainText("5 s");
      const revised = cards.nth(2);
      await expect(revised).toContainText("Prompt changed");
      await expect(revised).toContainText("10 s");
      const toggle = revised.getByRole("button", {
        name: /Shot 3 render prompt/i,
      });
      await expect(toggle).toHaveAttribute("aria-expanded", "false");
      await toggle.press("Enter");
      const previous = revised.getByLabel("Previous prompt");
      const proposed = revised.getByLabel("Proposed prompt");
      await expect(previous).toContainText("A slow pan follows <Subject 1>");
      await expect(proposed).toContainText(longDescription);
      const before = await bounds(previous);
      expect((await bounds(proposed)).y).toBeGreaterThanOrEqual(
        before.y + before.height,
      );
      expect(
        await changes.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await toggle.press("Space");
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.getByRole("button", { name: "Discard proposal" }).click();
    response = "reduced";
    await plan.click();
    const moved = changes.getByRole("listitem").nth(1);
    await expect(moved).toContainText("previously shot 3");
    await expect(moved).toContainText("Step into the waiting room → (cleared)");
    await expect(changes).toContainText(
      "Remove shot 2 · Brake beside the station",
    );
    await expect(
      changes.getByRole("button", { name: "Edit shot 2" }),
    ).toBeEnabled();
    const expandRetained = review.getByRole("button", {
      name: "Expand all prompts",
    });
    await expect(expandRetained).toBeEnabled();
    await expandRetained.click();
    await expect(changes.getByLabel("Proposed prompt")).toHaveCount(2);
    await discard.click();
    planner.close();
    await once(planner, "close");
    await plan.press("Enter");
    await expect(
      page.getByRole("alert").filter({ hasText: "Retry with Propose changes" }),
    ).toContainText("Propose changes failed");
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await page
      .getByRole("button", { name: /2\. Brake beside the station/ })
      .click();
    await expect(
      page.getByLabel("Render prompt", { exact: true }),
    ).toBeEditable();
    await page.reload();
    await expect(
      page.getByRole("button", { name: /1\. Pedal past the gate.*locked/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /2\. Brake beside the station/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByLabel("Scenario")).toHaveValue(new RegExp(line));
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await expect(page.getByText("Total cut length · 20 s")).toBeVisible();
    expect(calls).toBe(9);
  } finally {
    planner.close();
    await studio.stop();
    await generator.stop();
  }
});

test("switch planners across restarts without sharing credentials or falling back", async ({
  page,
}, info) => {
  const requests: { url?: string; auth?: string; model?: string }[] = [];
  const replies: ((content: string, finish?: "length" | "stop") => void)[] = [];
  let promptTokens = 6000;
  let replyLimit = 0;
  let truncated = false;
  const local = createServer(async (req, res) => {
    let data = "";
    for await (const chunk of req) data += chunk;
    requests.push({
      url: req.url,
      auth: req.headers.authorization,
      model: data ? JSON.parse(data).model : undefined,
    });
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v1/models")
      return res.end(JSON.stringify({ data: [{ id: "koboldcpp/Qwen4-35B" }] }));
    if (req.url === "/api/v1/config/max_context_length")
      return res.end(JSON.stringify({ value: 8192 }));
    if (req.url === "/api/extra/tokencount")
      return res.end(
        JSON.stringify({
          value: JSON.parse(data).messages?.length === 2 ? promptTokens : 0,
        }),
      );
    replyLimit = JSON.parse(data).max_tokens;
    if (!JSON.parse(data).stream) return res.writeHead(400).end();
    res.setHeader("Content-Type", "text/event-stream");
    function send(content: string, finish_reason: string | null = null) {
      res.write(
        `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason }] })}\n\n`,
      );
      if (finish_reason) res.end("data: [DONE]\n\n");
    }
    if (truncated) return send("{", "length");
    replies.push(send);
  });
  local.listen(0, "127.0.0.1");
  await once(local, "listening");
  const addr = local.address();
  if (!addr || typeof addr === "string") throw Error("Missing local address");
  const start = () =>
    startStudio(info.outputPath("library"), undefined, {
      KOBOLDCPP_PORT: "1",
      OPENAI_API_KEY: "",
      FILMMAKER_PLANNER_API_KEY: "fixture",
      FILMMAKER_PLANNER_BASE_URL: "http://127.0.0.1:1/v1",
    });
  let studio = await start();
  try {
    const select = page.getByLabel("LLM provider");
    const save = page.getByRole("button", { name: "Save planner" });
    await page.goto(`${studio.url}/configuration`);
    await expect(select).toHaveValue("custom");
    await page.getByLabel("KoboldCpp port").fill(String(addr.port));
    await page.getByRole("button", { name: "Save KoboldCpp settings" }).click();
    await expect(page.getByText(/Restart the studio/)).toBeVisible();
    await studio.stop();
    studio = await start();
    await page.goto(`${studio.url}/configuration`);
    await expect(page.getByLabel("KoboldCpp port")).toHaveValue(
      String(addr.port),
    );
    await select.selectOption("local");
    await save.click();
    await expect(
      page.getByText(/Active model · koboldcpp\/Qwen4/),
    ).toBeVisible();
    await studio.stop();
    studio = await start();
    await page.goto(studio.url);
    const header = page.getByRole("status", { name: "Studio status" });
    await expect(header).toContainText("Local · Qwen4 35B");
    await expect(header).toContainText("Qwen4 loaded");
    await page.getByLabel("Project name").fill("Local film");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    const plan = page.getByRole("button", { name: "Plan shots" });
    await page.getByRole("button", { name: "Plan from a brief" }).click();
    await page.getByLabel("Scenario").fill("A cyclist.");
    await expect(page.getByText(/Wan text only/)).toBeVisible();
    expect(requests.some((r) => r.url === "/v1/chat/completions")).toBe(false);
    await plan.click();
    await expect(header).toContainText("Planning shots");
    await expect(header).toContainText("Qwen4-35B");
    const progress = page.locator("#shots-description");
    await expect(progress).toContainText("Drafting shots");
    await expect.poll(() => replies.length).toBe(1);
    replies[0]("<think></think>\n```json\n");
    await expect(progress).toContainText(/\b24 characters received/);
    // The quiet interval also puts the next delta beyond the 500 ms throttle.
    await expect(progress).toContainText("No update for", { timeout: 20000 });
    replies[0]('{"shots":[');
    await expect(progress).toContainText(/\b34 characters received/);
    await expect(progress).not.toContainText("No update for");
    expect(
      requests
        .filter((r) => r.url !== "/v1/models")
        .map((r) => r.url)
        .sort(),
    ).toEqual([
      "/api/extra/tokencount",
      "/api/v1/config/max_context_length",
      "/v1/chat/completions",
    ]);
    expect(replyLimit).toBe(2160);
    expect(requests.every((r) => !r.auth)).toBe(true);
    expect(requests.find((r) => r.url === "/v1/chat/completions")?.model).toBe(
      "koboldcpp/Qwen4-35B",
    );
    replies[0]("", "length");
    await expect.poll(() => replies.length).toBe(2);
    await expect(progress).toContainText("Retrying with shorter descriptions");
    await expect(progress).not.toContainText("characters received");
    replies[1]("<think></think>\n");
    await expect(progress).toContainText(/\b16 characters received/);
    const content = JSON.stringify({
      shots: [
        {
          ...shots[0],
          profile: "wan-text@1",
          continuity: null,
          dialogue: "",
          inputs: { references: [] },
          continuation: null,
        },
      ],
    });
    replies[1](`\`\`\`json\n${content}\n\`\`\``, "stop");
    await expect(
      page.getByRole("region", { name: "Proposed changes" }),
    ).toContainText("Pedal past the gate");
    await page.request.post(`${studio.url}/api/configuration/planner`, {
      data: { provider: "openai" },
    });
    await expect(header).toContainText("OpenAI · gpt-4.1-mini", {
      timeout: 20000,
    });
    await expect(header).toContainText("Qwen4 loaded");
    await page.request.post(`${studio.url}/api/configuration/planner`, {
      data: { provider: "local" },
    });
    await page.getByRole("button", { name: "Discard proposal" }).click();
    truncated = true;
    await plan.click();
    await expect(page.getByText(/reached the reply limit/)).toBeVisible();
    await expect(progress).toContainText("Propose shots directly");
    promptTokens = 8200;
    await plan.click();
    await expect(page.getByText(/8192-token context/)).toBeVisible();
    expect(
      requests.filter((r) => r.url === "/v1/chat/completions"),
    ).toHaveLength(4);
    local.close();
    await once(local, "close");
    await plan.click();
    await expect(page.getByText(/Start KoboldCpp/)).toBeVisible();
    const settings = await page.context().newPage();
    await settings.goto(`${studio.url}/configuration`);
    await expect(settings.getByLabel("LLM provider")).toHaveValue("local");
    await settings.getByLabel("LLM provider").selectOption("openai");
    await settings.getByRole("button", { name: "Save planner" }).click();
    await expect(settings.getByText(/OpenAI selected/)).toBeVisible();
    await settings.close();
    await expect(header).toContainText("OpenAI · gpt-4.1-mini", {
      timeout: 20000,
    });
    await expect(header).toContainText("Qwen4 unloaded");
    await plan.click();
    await expect(page.getByText(/Set OPENAI_API_KEY/)).toBeVisible();
  } finally {
    local.close();
    await studio.stop();
  }
});

test("local planning retries a truncated four-shot H3 proposal with concise descriptions", async ({
  page,
}, info) => {
  const limits: number[] = [];
  const guidance: string[] = [];
  const draftRequests: { shots: { prompt: string }[] }[] = [];
  const local = createServer(async (req, res) => {
    let data = "";
    for await (const chunk of req) data += chunk;
    const send = (body: unknown) => res.end(JSON.stringify(body));
    if (req.url === "/v1/models")
      return send({ data: [{ id: "koboldcpp/Qwen4-35B" }] });
    if (req.url === "/api/v1/config/max_context_length")
      return send({ value: 8192 });
    if (req.url === "/api/extra/tokencount") {
      const draft = JSON.parse(JSON.parse(data).messages[1].content);
      if (draft.shots.length) {
        draftRequests.push(draft);
        return send({
          value: draft.shots.some((shot: { prompt: string }) => shot.prompt)
            ? 6000
            : 3200,
        });
      }
      return send({ value: limits.length ? 1950 : 2000 });
    }
    const { messages, max_tokens } = JSON.parse(data);
    limits.push(max_tokens);
    guidance.push(messages[0].content);
    // Simulate a truncated first answer independently of the prompt wording.
    if (limits.length === 1 || max_tokens < 4500)
      return send({
        choices: [
          { finish_reason: "length", message: { content: '{"shots":[' } },
        ],
      });
    const content = JSON.stringify({
      shots: Array.from({ length: 4 }, (_, i) => ({
        ...shots[2],
        action: `Cyclist beat ${i + 1}`,
        duration: 5,
        inputs: null,
        continuity: i === 1 ? "Continue the ride" : "Cut",
        continuation: i === 1 ? { sourceShot: 1, frame: "cut-end" } : null,
        prompt: cyclistPrompt("ref1", "ref2"),
      })),
    });
    send({ choices: [{ finish_reason: "stop", message: { content } }] });
  });
  local.listen(0, "127.0.0.1");
  await once(local, "listening");
  const addr = local.address();
  if (!addr || typeof addr === "string") throw Error("Missing local address");
  const studio = await startStudio(info.outputPath("library"), undefined, {
    KOBOLDCPP_PORT: String(addr.port),
  });
  try {
    await page.request.post(`${studio.url}/api/configuration/planner`, {
      data: { provider: "local" },
    });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("Four shots");
    await page.getByRole("button", { name: "Create project" }).click();
    await page.getByRole("button", { name: "Storyboard", exact: true }).click();
    await importReferences(page);
    await page.getByRole("button", { name: "Plan from a brief" }).click();
    await page
      .getByLabel("Scenario")
      .fill("Four shots of a cyclist entering a station.");
    const response = page.waitForResponse("**/storyboard/plan");
    await page.getByRole("button", { name: "Plan shots" }).click();
    const proposal = await (await response).json();
    expect(proposal.error).toBeUndefined();
    expect(proposal.cast).toHaveLength(1);
    expect(proposal.shots[1]).toMatchObject({
      profile: "h3-ref2va@1",
      continuity: "Continue the ride",
      cast: [{ memberId: proposal.cast?.[0]?.id }],
      inputs: { references: [{ role: "Setting" }] },
    });
    expect(proposal.shots[1]).not.toHaveProperty("continuation");
    await expect(
      page.getByRole("region", { name: "Proposed changes" }),
    ).toContainText("Cyclist beat 4");
    expect(limits).toEqual([6160, 6210]);
    await page.getByRole("button", { name: "Use this plan" }).click();
    await expect(page.getByLabel("Storyboard status")).toHaveText(
      "Saved revision 1",
    );
    await page.getByRole("button", { name: "Create", exact: true }).click();
    const replan = page.waitForResponse("**/storyboard/plan");
    await page.getByRole("button", { name: "Propose changes" }).click();
    expect((await (await replan).json()).error).toBeUndefined();
    expect(limits.slice(2)).toEqual([2160, 4960]);
    for (const system of guidance) {
      expect(system).toContain("Keep prompt.description under 100 words");
      expect(system).not.toContain("350–500 words");
    }
    expect(guidance[1]).toContain("Return compact JSON");
    const [original, retry] = draftRequests;
    expect(retry).toEqual({
      ...original,
      shots: original.shots.map((shot) => ({ ...shot, prompt: "" })),
    });
    await expect(
      page.getByRole("region", { name: "Proposed changes" }),
    ).toBeVisible();
  } finally {
    await studio.stop();
    local.close();
  }
});
