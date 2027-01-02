import { once } from "node:events";
import { exportCut } from "../qualification/first-cut.ts";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import {
  expect,
  test,
  type Page,
  type Locator,
  type TestInfo,
} from "@playwright/test";
import { blankShot, blankStoryboard } from "../shared/storyboard.ts";
import {
  frameNumbers,
  numberedTake,
  wanClip,
  h3Shot,
  h3Clip,
} from "./footage.ts";
import { startGenerator } from "./generator.ts";
import { startStudio } from "./studio.ts";

async function draft(
  page: Page,
  url: string,
  identity = false,
  interval: boolean | "mixed" = false,
) {
  const { id } = await (
    await page.request.post(`${url}/api/projects`, {
      data: { name: "Signal box" },
    })
  ).json();
  const endpoint = `${url}/api/projects/${id}`;
  const first = await h3Shot(page, endpoint, "Cyclist enters the station.", 5);
  const saved = await page.request.post(`${endpoint}/storyboard`, {
    data: {
      ...blankStoryboard(),
      filmPreset: "wide-large",
      shots: [
        "Cyclist enters the station.",
        "Lamp changes from dark to glowing.",
      ]
        .slice(0, interval === true ? 1 : 2)
        .map((action, i) => ({
          ...(interval &&
            !i && {
              staging: { view: "person", window: { start: 0.5, end: 4.5 } },
            }),
          ...blankShot(),
          profile: "wan-text@1",
          duration: i ? 1 : 5,
          prompt: action,
          ...(!i && first),
          ...(interval && { sound: i ? "Silent Wan" : "Intentional silence" }),
          action: interval && i ? "Station light glows." : action,
          ...(identity &&
            i === 1 && {
              state: {
                facts: [
                  {
                    subject: "Lamp",
                    attribute: "prop identity",
                    identity: true,
                    start: "brass body",
                  },
                ],
                applied: "Lamp prop identity is brass body.",
              },
              prompt: `${action} Lamp prop identity is brass body.`,
            }),
          continuity: i ? "Intentional jump to dusk." : "",
          startState: i ? "Lamp off" : "Cyclist outside",
          endState: i ? "Lamp lit" : "Cyclist inside",
        })),
    },
  });
  expect(saved.ok()).toBeTruthy();
  await page.goto(`${url}?project=${id}`);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Render").click();
  await button("Render draft").click();
  await button("Review cut").click({ timeout: 60000 });
  return { button, endpoint };
}

test("a missing evaluator leaves timecoded evidence from the selected draft available for manual review", async ({
  page,
}, info) => {
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(info.outputPath("library"), generator.url, {
    FILMMAKER_VISION_MODEL: "",
  });
  try {
    generator.outputOverrides.set(
      1,
      await numberedTake(info.outputPath("count.mp4"), false, true),
    );
    generator.outputOverrides.set(
      2,
      await wanClip(info.outputPath("lamp.mp4"), "512:288", 17),
    );
    const { button, endpoint } = await draft(page, studio.url);
    const player = page.getByLabel("Draft player");
    const original = await player.getAttribute("src");
    await page.getByRole("tab", { name: "Picture" }).click();
    await button("Score picture and sound").click({ timeout: 30000 });
    await expect(page.getByText(/Picture · Inconclusive/)).toBeVisible();
    await page.getByRole("tab", { name: "Audio" }).click();
    await expect(
      page.getByRole("link", { name: "Download audio report" }),
    ).toBeVisible();
    await page.getByRole("tab", { name: "Compare & trim" }).click();
    await page.getByLabel("Source offset (frames)").fill("32");
    await button("Apply source offset").click();
    await expect(player).not.toHaveAttribute("src", original ?? "", {
      timeout: 60000,
    });
    await expect(
      page.getByRole("link", { name: "Download audio report" }),
    ).toHaveCount(0);
    await expect(page.getByText(/Picture · Inconclusive/)).toHaveCount(0);
    const current = async () =>
      (await (await page.request.get(`${endpoint}/films`)).json()).current;
    const cut = await current();
    await page.getByRole("tab", { name: "Picture" }).click();
    await button("Inspect picture").click();
    const review = page.getByRole("region", { name: "Visual review" });
    await expect(review).toContainText(/Needs attention.*local vision model/i, {
      timeout: 30000,
    });
    await expect(review).toContainText("Cyclist enters the station.");
    const pictures = review.getByRole("img", { name: /Shot 1 ·/ });
    const images = await pictures.evaluateAll((imgs) =>
      imgs.map((img) => (img as HTMLImageElement).src),
    );
    const numbers = images.map(
      (url) => frameNumbers(Buffer.from(url.split(",")[1], "base64"))[0],
    );
    expect(numbers[0]).toBe(48);
    expect(numbers).toContain(78);
    expect(numbers).toContain(108);
    expect(numbers).toContain(138);
    expect(numbers.at(-1)).toBe(167);
    expect(numbers.length).toBeGreaterThan(3);
    const download = page.waitForEvent("download");
    await review.getByRole("link", { name: "Download visual report" }).click();
    const report = JSON.parse(
      await readFile(await (await download).path(), "utf8"),
    );
    expect(report.score.verdict).toBe("inconclusive");
    expect(report.shots[0].assessment.shot.verdict).toBe("inconclusive");
    expect(report.shots[1].assessment.join.verdict).toBe("inconclusive");
    await review.getByRole("button", { name: /Shot 1 · 00:04:15/ }).click();
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeCloseTo(79 / 16, 3);
    expect(await current()).toEqual(cut);
    expect(generator.submissions).toHaveLength(2);
  } finally {
    await studio.stop();
    await generator.stop();
  }
});

async function localVision() {
  const prompts: { content: string; images: string[] }[] = [];
  const settings = {
    unloaded: false,
    outcome: "fail",
    omitAfter: false,
    badJoin: false,
    pictureReviews: 0,
    whiteFrames: 0,
    invalidDone: false,
    incompleteSecond: false,
    unloadFailed: false,
    remote: false,
    badCitation: false,
    resident: false,
    gaze: (_shot: number, id: string): string =>
      id === "alice" ? "right" : "left",
    left: (_shot: number, _frame: number) => "bob",
  };
  const server = createServer(async (req, res) => {
    const bytes = [];
    for await (const chunk of req) bytes.push(chunk);
    const data = JSON.parse(Buffer.concat(bytes).toString() || "{}");
    if (req.url === "/api/show")
      return res.end(
        JSON.stringify({
          capabilities: ["vision", "completion"],
          model_info: { "general.architecture": "test" },
          remote_host: settings.remote ? "https://example.invalid" : undefined,
        }),
      );
    if (req.url === "/api/ps")
      return res.end(
        JSON.stringify({
          models: settings.resident ? [{ name: "test:local" }] : [],
        }),
      );
    if (req.url === "/api/tags")
      return res.end(
        JSON.stringify({
          models: [{ name: "test:local", size: 1024 ** 3, digest: "fixture" }],
        }),
      );
    if (req.url === "/api/generate" && data.keep_alive === 0) {
      settings.unloaded = true;
      return res.end(JSON.stringify({ done: !settings.unloadFailed }));
    }
    if (req.url !== "/api/chat") return res.writeHead(404).end();
    if (
      data.think !== false ||
      !data.messages[0].content.includes("compact JSON")
    )
      return res.end(JSON.stringify({ done: true, done_reason: "length" }));
    const prompt = data.messages.at(-1);
    prompts.push(prompt);
    const { screenOrder, gaze } = JSON.parse(prompt.content);
    if (gaze) {
      const answer = settings.gaze(gaze.shot, gaze.person.id);
      return res.end(
        JSON.stringify({
          done: true,
          message: {
            content: JSON.stringify({
              gaze: {
                answer,
                observation:
                  answer === "occluded"
                    ? "A pillar hides the eyes."
                    : `${gaze.person.name} looks ${answer}.`,
              },
            }),
          },
        }),
      );
    }
    if (screenOrder) {
      const answer = settings.left(screenOrder.shot, screenOrder.frame);
      const observation =
        answer === "bob"
          ? "Green coat on the left, red on the right."
          : answer === "unknown"
            ? "Two people with similar features."
            : answer === "occluded"
              ? "A pillar hides one person."
              : "Red coat on the left, green on the right.";
      return res.end(
        JSON.stringify({
          done: true,
          message: {
            content: JSON.stringify({ left: { answer, observation } }),
          },
        }),
      );
    }
    const { question, questions, currentFrames } = JSON.parse(prompt.content);
    if (questions) {
      if (questions.action0.states.visible)
        return res.end(
          JSON.stringify({
            done: true,
            message: {
              content: JSON.stringify({
                action0: {
                  answer: "visible",
                  observation: "Yellow glow on lamp.",
                },
              }),
            },
          }),
        );
      const frame = frameNumbers(Buffer.from(prompt.images[0], "base64"))[0];
      // Deliberately hallucinate a complete action in the frozen white clip.
      const n = frame === 255 ? settings.whiteFrames++ * 120 : frame;
      const answer =
        n < 108
          ? "before"
          : n < 168 || (settings.omitAfter && settings.pictureReviews > 1)
            ? "during"
            : "after";
      const observation = {
        before: "Rider outside station.",
        during: "Rider passing doorway.",
        after: "Rider inside station.",
      }[answer];
      return res.end(
        JSON.stringify({
          done: true,
          message: {
            content: JSON.stringify({ action0: { answer, observation } }),
          },
        }),
      );
    }
    if (question) {
      const duplicate = question.includes("multiple copies");
      const count = question.includes("quantity");
      const answer = count ? duplicate : question.includes("support");
      const observation = count
        ? "Two matching brass lamps are visible side by side."
        : "The brass body is unchanged in all views.";
      return res.end(
        JSON.stringify({
          done: true,
          message: {
            content: JSON.stringify({
              finding: { answer: answer ? "yes" : "no", observation },
            }),
          },
        }),
      );
    }
    const firstShot = JSON.parse(prompt.content).current.shot === 1;
    if (firstShot) settings.pictureReviews++;
    const assessment = firstShot
      ? {
          shot: {
            status: settings.outcome !== "fail" ? "consistent" : "issue",
            frame: settings.badCitation
              ? 5000
              : currentFrames.includes(40)
                ? 40
                : currentFrames[0],
            observation:
              settings.outcome !== "fail"
                ? "Rider moves inside."
                : "Rider heads out of the station.",
          },
        }
      : {
          shot: {
            status: settings.outcome === "pass" ? "consistent" : "uncertain",
            frame: currentFrames?.at(-1) ?? 95,
            observation:
              settings.outcome === "pass"
                ? "Lamp is glowing."
                : "Glare hides the bulb.",
          },
          join: {
            status: settings.badJoin ? "uncertain" : "consistent",
            frame: currentFrames[0],
            observation: "The planned time jump explains the lighting.",
          },
        };
    res.end(
      JSON.stringify({
        done: settings.invalidDone ? "false" : true,
        done_reason:
          settings.incompleteSecond && assessment.join ? "length" : "stop",
        message: { content: JSON.stringify(assessment) },
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing port");
  return {
    prompts,
    settings,
    env: {
      FILMMAKER_VISION_PORT: String(address.port),
      FILMMAKER_VISION_MODEL: "test:local",
    },
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function conversationReview(
  page: Page,
  info: TestInfo,
  views: {
    action?: string;
    framing?: string;
    visible?: string[];
    blocking?: object;
    faceToFace?: boolean;
  }[],
  check: (ctx: {
    review: Locator;
    vision: Awaited<ReturnType<typeof localVision>>;
    inspect: (verdict: RegExp) => Promise<void>;
    click: (name: string) => Promise<void>;
    endpoint: string;
  }) => Promise<void>,
) {
  test.setTimeout(240000);
  const vision = await localVision();
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(
    info.outputPath("library"),
    generator.url,
    vision.env,
  );
  try {
    const clip = await numberedTake(info.outputPath("count.mp4"), false, true);
    for (const i of views.keys()) generator.outputOverrides.set(i + 1, clip);
    const { id } = await (
      await page.request.post(`${studio.url}/api/projects`, {
        data: { name: "Two coats" },
      })
    ).json();
    const endpoint = `${studio.url}/api/projects/${id}`;
    const action = "Alice and Bob talk.";
    const first = await h3Shot(page, endpoint, action, 5);
    const cast = ["Alice", "Bob"].map((name, i) => ({
      id: name.toLowerCase(),
      name,
      appearance: i ? "Green coat" : "Red coat",
      costume: "",
      portraitIds: [],
    }));
    const saved = await page.request.post(`${endpoint}/storyboard`, {
      data: {
        ...blankStoryboard(),
        filmPreset: "wide-large",
        cast,
        shots: views.map(({ visible = ["alice", "bob"], ...view }, i) => ({
          ...blankShot(),
          ...first,
          action,
          cast: visible.map((memberId) => ({ memberId, textOnly: true })),
          blocking: { start: ["alice", "bob"], inherited: !!i },
          ...view,
        })),
      },
    });
    expect(saved.ok(), await saved.text()).toBeTruthy();
    await page.goto(`${studio.url}?project=${id}`);
    const click = (name: string) =>
      page.getByRole("button", { name, exact: true }).click({ timeout: 60000 });
    await click("Render");
    await click("Render draft");
    await click("Review cut");
    generator.faults.unavailableQueue = true;
    generator.faults.freeVram = 12 * 1024 ** 3;
    vision.settings.outcome = "pass";
    const review = page.getByRole("region", { name: "Visual review" });
    const inspect = async (verdict: RegExp) => {
      await page.getByRole("tab", { name: "Picture" }).click();
      await click("Inspect picture");
      await expect(review.getByRole("status")).toContainText(verdict, {
        timeout: 30000,
      });
    };
    await check({ review, vision, inspect, click, endpoint });
    expect(generator.submissions).toHaveLength(views.length);
  } finally {
    await studio.stop();
    await generator.stop();
    await vision.stop();
  }
}

test("planned gaze in singles and two-shots skips inserts and glances", async ({
  page,
}, info) => {
  await conversationReview(
    page,
    info,
    [
      { faceToFace: true },
      { action: "Alice listens.", visible: ["alice"], faceToFace: true },
      { action: "Bob replies.", visible: ["bob"], faceToFace: true },
      { action: "Alice glances away.", visible: ["alice"], faceToFace: true },
      { action: "Insert of a clock.", visible: [] },
    ],
    async ({ review, vision, inspect, endpoint, click }) => {
      const current = async () =>
        (await (await page.request.get(`${endpoint}/films`)).json()).current;
      const cut = await current();
      vision.settings.left = () => "alice";
      await inspect(/Pass/);
      const gaze = (i: number) =>
        review.getByRole("group", { name: `Gaze · Shot ${i}` });
      await expect(gaze(2)).toContainText(/Expected Alice.*right.*Pass/);
      await expect(gaze(3)).toContainText(/Expected Bob.*left.*Pass/);
      await expect(gaze(4)).toHaveCount(0);
      await expect(gaze(5)).toHaveCount(0);
      await expect(
        review.getByRole("group", { name: /Screen order · Shot/ }),
      ).toHaveCount(1);
      vision.settings.gaze = (shot, id) =>
        shot === 1 && id === "bob" ? "occluded" : "right";
      await inspect(/Fail/);
      await expect(gaze(3)).toContainText(/Fail.*Bob.*right/);
      await expect(gaze(1)).toContainText(/Alice.*Pass.*Bob.*Inconclusive/);
      await expect(
        review.getByRole("group", { name: "Screen order · Shot 1" }),
      ).toContainText("Pass");
      await gaze(3).getByRole("button", { name: "00:10:00" }).click();
      await expect
        .poll(() =>
          page
            .getByLabel("Draft player")
            .evaluate((v: HTMLVideoElement) => v.currentTime),
        )
        .toBeCloseTo(10, 3);
      expect(await current()).toEqual(cut);
      const board = await (
        await page.request.get(`${endpoint}/storyboard`)
      ).json();
      board.shots[2].faceToFace = false;
      await expect(
        await page.request.post(`${endpoint}/storyboard`, { data: board }),
      ).toBeOK();
      await page.reload();
      await click("Review & export");
      await expect(gaze(3)).toHaveCount(0);
      await inspect(/Inconclusive/);
      await expect(gaze(3)).toHaveCount(0);
      await expect(gaze(2)).toContainText("Pass");
      expect((await current()).takeIds).toEqual(cut.takeIds);
    },
  );
});

test("screen order follows an exchange, a sustained reversal and a temporary reverse angle", async ({
  page,
}, info) => {
  const start = ["alice", "bob"],
    end = ["bob", "alice"];
  const reason = "Show reactions from the doorway";
  await conversationReview(
    page,
    info,
    [
      {
        action: "They exchange places.",
        blocking: { start, end, inherited: false },
      },
      { blocking: { start: end, inherited: true } },
      {
        blocking: {
          start,
          inherited: false,
          reverse: { scope: "scene", reason },
        },
      },
      {},
      {
        blocking: {
          start: end,
          inherited: false,
          reverse: { scope: "shot", reason },
        },
      },
      {},
    ],
    async ({ review, vision, inspect }) => {
      const left = (shot: number, frame: number) =>
        shot === 2 || shot === 5 || (shot === 1 && frame >= 60)
          ? "bob"
          : "alice";
      vision.settings.left = left;
      await inspect(/Pass/);
      const order = (label: string) =>
        review.getByRole("group", { name: `Screen order · ${label}` });
      await expect(order("Shot 1")).toContainText(
        /Expected Alice → Bob.*Pass.*Expected Bob → Alice.*Pass/,
      );
      for (const i of [1, 2, 3, 4, 5]) {
        await expect(order(`Join ${i} → ${i + 1}`)).toContainText(
          i === 1 || i === 3 ? /Same order.*Pass/ : /Reversed order.*Pass/,
        );
      }
      vision.settings.left = (shot, frame) =>
        shot === 1 && frame === 119 ? "occluded" : left(shot, frame);
      await inspect(/Inconclusive/);
      await expect(order("Join 1 → 2")).toContainText("Inconclusive");
      vision.settings.left = (shot, frame) =>
        shot === 6 ? "bob" : shot === 1 ? "alice" : left(shot, frame);
      await inspect(/Fail/);
      await expect(order("Shot 1")).toContainText(/Expected Bob → Alice.*Fail/);
      await expect(order("Join 5 → 6")).toContainText(
        /Fail.*Bob → Alice.*Bob → Alice/,
      );
    },
  );
});

test("screen order compares both stable shots with the plan and each other", async ({
  page,
}, info) => {
  await conversationReview(
    page,
    info,
    [{ framing: "Wide" }, { framing: "Medium" }],
    async ({ review, vision, inspect, click, endpoint }) => {
      await inspect(/Fail/);
      for (const shot of [1, 2]) {
        await expect(
          review.getByRole("group", { name: `Screen order · Shot ${shot}` }),
        ).toContainText(/Expected Alice → Bob.*Fail.*Bob → Alice/);
      }
      const join = review.getByRole("group", {
        name: "Screen order · Join 1 → 2",
      });
      await expect(join).toContainText(/Pass.*Bob → Alice.*Bob → Alice/);
      const cut = (await (await page.request.get(`${endpoint}/films`)).json())
        .current;
      await exportCut(
        page,
        cut.id,
        "draft",
        info.outputPath("reversed.mp4"),
        10,
        512,
        288,
        24,
      );
      vision.settings.left = (shot) => (shot === 1 ? "alice" : "bob");
      await inspect(/Fail/);
      await expect(join).toContainText(/Fail.*Alice → Bob.*Bob → Alice/);
      vision.settings.left = () => "alice";
      await inspect(/Pass/);
      vision.settings.left = (_shot, frame) =>
        frame === 0 ? "unknown" : frame === 120 ? "occluded" : "invalid";
      await inspect(/Inconclusive/);
      await expect(review).toContainText(
        /Identity uncertain.*Invalid evidence.*Occluded/,
      );
      await expect(join).toContainText("Inconclusive");
      await expect(review.getByRole("img").first()).toBeVisible();
      vision.settings.remote = true;
      await inspect(/Inconclusive.*locally installed/);
      await expect(review).toContainText("Evaluation unavailable");
      vision.settings.remote = false;
      vision.settings.left = (shot, frame) =>
        shot === 1 && frame === 60 ? "bob" : "alice";
      await inspect(/Fail/);
      const shotOne = review.getByRole("group", {
        name: "Screen order · Shot 1",
      });
      await shotOne.getByRole("button", { name: "00:02:12" }).click();
      const player = page.getByLabel("Draft player");
      await expect
        .poll(() => player.evaluate((v: HTMLVideoElement) => v.currentTime))
        .toBeCloseTo(2.5, 3);
      await page.getByRole("tab", { name: "Compare & trim" }).click();
      await page.getByLabel("Trim end (frames)").fill("72");
      await click("Apply trims");
      await expect(player).not.toHaveAttribute(
        "src",
        `/api/films/${cut.id}/media`,
        { timeout: 60000 },
      );
      await expect(shotOne).toHaveCount(0);
      await inspect(/Pass/);
      await expect(join.getByRole("button")).toHaveText([
        "00:01:23",
        "00:02:00",
      ]);
      await click("Storyboard");
      await page
        .getByText("Advanced shot inputs", { exact: true })
        .first()
        .click();
      await page
        .getByLabel("Framing", { exact: true })
        .first()
        .fill("Wide, from above");
      await click("Review & export");
      await expect(shotOne).toHaveCount(0);
      await expect(
        review.getByRole("button", { name: "Inspect picture" }),
      ).toBeDisabled();
      await click("Storyboard");
      await click("Save storyboard");
      await click("Review & export");
      await inspect(/Pass/);
      const download = page.waitForEvent("download");
      await review
        .getByRole("link", { name: "Download visual report" })
        .click();
      const report = JSON.parse(
        await readFile(await (await download).path(), "utf8"),
      );
      expect(report.revision).toBeGreaterThan(cut.board.revision);
      expect(report.shots[0].framing).toBe("Wide, from above");
      expect(report.shots[0].assessment.order.at(-1).frame).toBe(47);
    },
  );
});

test("visual findings cite real evidence and distinguish a permitted jump from an uncertain action without approving or replacing the draft", async ({
  page,
}, info) => {
  const evaluator = await localVision();
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(
    info.outputPath("library"),
    generator.url,
    evaluator.env,
  );
  try {
    generator.outputOverrides.set(
      1,
      await numberedTake(info.outputPath("count.mp4"), false, true),
    );
    generator.outputOverrides.set(
      2,
      await wanClip(info.outputPath("lamp.mp4"), "512:288", 17),
    );
    const { button, endpoint } = await draft(page, studio.url);
    generator.faults.unavailableQueue = true;
    generator.faults.freeVram = 12 * 1024 ** 3;
    const film = async () =>
      (await (await page.request.get(`${endpoint}/films`)).json()).current;
    const original = await film();
    await page.getByRole("tab", { name: "Picture" }).click();
    await button("Inspect picture").click();
    const review = page.getByRole("region", { name: "Visual review" });
    await expect(review).toContainText(
      /Shot 1.*Cyclist enters.*00:02:08.*Rider heads out/,
      { timeout: 30000 },
    );
    await expect(review).toContainText(
      /Needs attention.*Shot 2.*Inconclusive.*00:05:15.*Glare hides/,
    );
    await expect(review).toContainText(
      /Join 1 → 2.*Intentional jump to dusk.*planned time jump/,
    );
    expect(evaluator.prompts[1].content).toContain("Lamp off");
    expect(evaluator.prompts[1].content).toContain("Intentional jump to dusk.");
    expect(evaluator.prompts[1].images[0]).toBe(
      evaluator.prompts[0].images.at(-1),
    );
    expect(evaluator.prompts[1].images[1]).not.toBe(
      evaluator.prompts[1].images[0],
    );
    expect(evaluator.settings.unloaded).toBeTruthy();
    const log = review.getByRole("link", { name: "Download visual report" });
    await expect(log).toBeVisible();
    const download = page.waitForEvent("download");
    await log.click();
    const report = JSON.parse(
      await readFile(await (await download).path(), "utf8"),
    );
    expect(report).toMatchObject({
      status: "needs-attention",
      score: { verdict: "fail", evaluator: "picture@5/test:local/fixture" },
      cutId: original.id,
      takeIds: original.takeIds,
      model: "test:local",
      digest: "fixture",
      fps: 16,
    });
    expect(report.shots[0].frames).toContain(40);
    expect(report.shots[0].assessment.shot).toMatchObject({
      frame: 40,
      status: "issue",
      verdict: "fail",
    });
    expect(report.shots[1].assessment.shot.verdict).toBe("inconclusive");
    expect(report.shots[1].assessment.join.verdict).toBe("pass");
    expect(report.shots[1].assessment.comparison).toMatchObject({
      frame: 80,
      verdict: "pass",
    });
    expect(evaluator.prompts[2].images.length).toBeGreaterThanOrEqual(4);
    expect(report.shots[1].expected).toContain(
      "Lamp changes from dark to glowing.",
    );
    expect(report.shots[1].continuity).toContain("Intentional jump to dusk.");
    await expect(review.getByRole("status")).toContainText(
      /Fail.*1 failed.*1 inconclusive/,
    );
    expect(JSON.stringify(report)).not.toContain(
      evaluator.prompts[0].images[0],
    );
    evaluator.settings.outcome = "inconclusive";
    await button("Inspect picture").click();
    await expect(review.getByRole("status")).toContainText(
      /Inconclusive.*1 inconclusive/,
      { timeout: 30000 },
    );
    evaluator.settings.outcome = "pass";
    await button("Inspect picture").click();
    await expect(review.getByRole("status")).toContainText(/Pass.*3 passed/, {
      timeout: 30000,
    });
    await expect(review).not.toContainText("Needs attention");
    expect(generator.submissions).toHaveLength(2);
    expect(await film()).toEqual(original);
  } finally {
    await studio.stop();
    await generator.stop();
    await evaluator.stop();
  }
});

test("unsafe or unavailable evaluation sends no frames and invalid evidence cannot pass review", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const evaluator = await localVision();
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(
    info.outputPath("library"),
    generator.url,
    evaluator.env,
  );
  try {
    generator.outputOverrides.set(
      1,
      await numberedTake(info.outputPath("count.mp4"), false, true),
    );
    generator.outputOverrides.set(
      2,
      await wanClip(info.outputPath("lamp.mp4"), "512:288", 17),
    );
    const { button } = await draft(page, studio.url);
    const review = page.getByRole("region", { name: "Visual review" });
    const inspect = async (reason: RegExp) => {
      await page.getByRole("tab", { name: "Picture" }).click();
      await button("Inspect picture").click();
      await expect(review.getByRole("status")).toContainText(reason, {
        timeout: 30000,
      });
      await expect(review.getByRole("img").first()).toBeVisible();
    };
    evaluator.settings.remote = true;
    await inspect(/Needs attention.*locally installed/i);
    evaluator.settings.remote = false;
    await inspect(/ComfyUI is busy/);
    generator.faults.unavailableQueue = true;
    await inspect(/Insufficient free GPU memory/);
    generator.faults.freeVram = 12 * 1024 ** 3;
    evaluator.settings.resident = true;
    await inspect(/already loaded/i);
    expect(evaluator.prompts).toHaveLength(0);
    evaluator.settings.resident = false;
    evaluator.settings.badCitation = true;
    await inspect(/valid evidence/i);
    expect(evaluator.settings.unloaded).toBeTruthy();
    await expect(review).not.toContainText("Rider heads out");
    evaluator.settings.badCitation = false;
    evaluator.settings.incompleteSecond = true;
    await inspect(/Fail.*1 failed.*2 inconclusive.*incomplete review/);
    await expect(review).toContainText("Rider heads out");
    evaluator.settings.incompleteSecond = false;
    evaluator.settings.outcome = "pass";
    evaluator.settings.unloadFailed = true;
    await inspect(/Inconclusive.*unloaded/);
    await expect(review).toContainText("Rider moves inside");
    evaluator.settings.unloadFailed = false;
    evaluator.settings.invalidDone = true;
    await inspect(/Inconclusive.*incomplete review/);
    expect(generator.submissions).toHaveLength(2);
  } finally {
    await studio.stop();
    await generator.stop();
    await evaluator.stop();
  }
});

test("a visible second lamp blocks a passing general assessment and cites the observations", async ({
  page,
}, info) => {
  test.setTimeout(300000);
  const evaluator = await localVision();
  const generator = await startGenerator(info.outputPath("backend"));
  const studio = await startStudio(
    info.outputPath("library"),
    generator.url,
    evaluator.env,
  );
  try {
    generator.outputOverrides.set(
      1,
      await numberedTake(info.outputPath("count.mp4"), false, true),
    );
    generator.outputOverrides.set(
      2,
      await wanClip(info.outputPath("lamp.mp4"), "512:288", 17),
    );
    const { button } = await draft(page, studio.url, true);
    generator.faults.unavailableQueue = true;
    generator.faults.freeVram = 12 * 1024 ** 3;
    evaluator.settings.outcome = "pass";
    await page.getByRole("tab", { name: "Picture" }).click();
    await button("Inspect picture").click();
    const review = page.getByRole("region", { name: "Visual review" });
    await expect(review.getByRole("status")).toContainText(/Fail.*1 failed/, {
      timeout: 15000,
    });
    await expect(review).toContainText(
      /Lamp · quantity.*Exactly one.*Two matching brass lamps/,
    );
    expect(generator.submissions).toHaveLength(2);
  } finally {
    await studio.stop();
    await generator.stop();
    await evaluator.stop();
  }
});

for (const mode of [
  "reject",
  "undo",
  "alternate",
  "frozen",
  "mixed",
  "bad join",
] as const)
  test(`interval repair · ${mode}`, async ({ page }, info) => {
    test.setTimeout(420000);
    const generator = await startGenerator(info.outputPath("backend"));
    const vision = await localVision();
    vision.settings.outcome = "pass";
    const missing = mode === "reject";
    vision.settings.omitAfter = missing;
    const mixed = mode === "mixed" || mode === "bad join";
    vision.settings.badJoin = mode === "bad join";
    generator.faults.freeVram = 12 * 1024 ** 3;
    const launch = () =>
      startStudio(info.outputPath("library"), generator.url, vision.env);
    let studio = await launch();
    try {
      const clock = await numberedTake(
        info.outputPath("clock.mp4"),
        false,
        true,
      );
      const alternate = mode === "alternate" || mode === "frozen";
      generator.outputOverrides.set(
        1,
        alternate
          ? await h3Clip(
              info.outputPath("still.mp4"),
              "512x288",
              mode === "frozen" ? "white" : "black",
            )
          : clock,
      );
      if (mixed)
        generator.outputOverrides.set(
          2,
          await wanClip(info.outputPath("lamp.mp4"), "512:288", 17),
        );
      const { button, endpoint } = await draft(
        page,
        studio.url,
        false,
        mixed ? "mixed" : true,
      );
      if (alternate) {
        generator.outputOverrides.set(2, clock);
        await page.getByRole("tab", { name: "Retakes" }).click();
        await page.getByLabel("Retake shot 1").check();
        await page.getByLabel("Retake seed").selectOption("fresh");
        await button("Render 1 marked shot").click();
        await expect(page.getByText("Retakes ready to compare")).toBeVisible({
          timeout: 60000,
        });
      }
      generator.faults.unavailableQueue = true;
      const id = endpoint.split("/").at(-1);
      const state = async () =>
        (
          await page.request.get(`${studio.url}/api/projects/${id}/films`)
        ).json();
      const original = (await state()).current;
      await page.getByRole("tab", { name: "Repairs" }).click();
      await page.getByLabel("Extra video render limit").fill("0");
      await button("Check and repair").click();
      await expect(page.getByLabel("Cut repairs")).toContainText(
        /Needs attention|Verified interval repair/,
        { timeout: 90000 },
      );
      await page.getByRole("tab", { name: "Repairs" }).click();
      const panel = page.getByRole("region", { name: "Cut repairs" });
      await expect(panel.getByRole("status")).toContainText(
        mode === "bad join"
          ? "unresolved join"
          : missing
            ? "Missing ordered action"
            : "Verified interval repair",
        { timeout: 90000 },
      );
      const { current, latest } = await state();
      expect(latest.repair.intervals.first.cutId).toBe(original.id);
      expect(latest.repair.intervals.revised.cutId).toBe(latest.id);
      expect(generator.submissions).toHaveLength(alternate || mixed ? 2 : 1);
      if (missing || mode === "bad join") {
        expect(current.id).toBe(original.id);
        return;
      }
      expect(current.correctedFrom).toBe(original.id);
      if (alternate) {
        expect(current.takeIds[0]).not.toBe(original.takeIds[0]);
        expect(latest.repair.intervals.sources).toHaveLength(2);
        if (mode === "frozen") {
          expect(
            latest.repair.intervals.sources.every(
              (s: { best?: unknown }) => s.best,
            ),
          ).toBeTruthy();
          expect(latest.repair.intervals.first.problems).toContain(
            "Shot 1 · motion unconfirmed.",
          );
        }
      }
      const shot = current.board.shots[0];
      expect(shot.staging.window.start).toBe(0.5);
      expect(current.sourceOffsets[shot.id]).toBeGreaterThan(
        current.settings.fps / 2,
      );
      expect(current.mix[shot.id].mute).toBeTruthy();
      expect(current.media.frames).toBe(original.media.frames);
      await studio.stop();
      studio = await launch();
      await page.goto(`${studio.url}?project=${id}`);
      await button("Review & export").click();
      await page.getByRole("tab", { name: "Repairs" }).click();
      await panel.getByText("Interval evidence").click();
      await expect(panel).toContainText("Planned 0.5–4.5 s");
      await expect(panel).toContainText("Observed");
      await button("Undo interval repair").click();
      await expect
        .poll(async () => (await state()).current.id, { timeout: 30000 })
        .not.toBe(current.id);
      const restored = (await state()).current;
      expect(restored.takeIds).toEqual(original.takeIds);
      expect(restored.sourceOffsets).toEqual(original.sourceOffsets);
      expect(restored.mix).toEqual(original.mix);
      expect(generator.submissions).toHaveLength(alternate || mixed ? 2 : 1);
    } finally {
      await studio.stop();
      await vision.stop();
      await generator.stop();
    }
  });
