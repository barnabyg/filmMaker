import { expect } from "@playwright/test";
import { once } from "node:events";
import { createServer, request } from "node:http";
import { text } from "node:stream/consumers";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "../tests/planning-fixture.ts";
import { startStudio, fixtureVision } from "../tests/studio.ts";
import type { Shot } from "../shared/storyboard.ts";

const scenarios = [
  "A 20-second film. A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship.",
  "A 40-second film. At dusk a cyclist parks outside a signal box, enters, lights a lamp and looks back at the bicycle.",
  "A 60-second film. A courier tells a watchmaker “This is yours,” hands over a red box and leaves. Alone, the watchmaker opens it and finds a ticking watch.",
  "A 20-second film. A traveller walks along the platform and sits down.",
];
const target = 0.9;
const minute = 60000;
// The workstation normally takes under two minutes per brief and under
// one minute per model call. Allow for cold start and multiple corrections.
const callBudget = 4 * minute;
const trialBudget = 30 * minute;
const trials = Array.from({ length: 3 }, () => scenarios).flat();

test("local planning from a single brief without live generation", async ({
  page,
  services,
}, info) => {
  test.setTimeout((trialBudget + 5 * minute) * trials.length + 10 * minute);
  const output = path.resolve("projects/planning", String(Date.now()));
  await mkdir(output, { recursive: true });
  console.log(output);
  await writeFile(
    path.join(output, "inputs.json"),
    JSON.stringify(trials, null, 2),
  );
  const calls: {
    stage: string;
    retry: boolean;
    answer: string;
    problem?: string;
  }[] = [];
  let conceal = "";
  // Record the unmodified responses and count automatic corrections. Only
  // local text requests go to KoboldCpp. Images and their review are fixtures.
  let truncated = false;
  const relay = createServer(async (req, res) => {
    const body = await text(req);
    const chat = req.url === "/v1/chat/completions";
    if (
      !chat &&
      ![
        "/v1/models",
        "/api/v1/config/max_context_length",
        "/api/extra/tokencount",
      ].includes(req.url ?? "")
    ) {
      res.writeHead(404).end();
      return;
    }
    const upstream = request(
      {
        host: "127.0.0.1",
        port: 5001,
        path: req.url,
        method: req.method,
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(callBudget),
      },
      async (response) => {
        const raw = await text(response);
        if (chat && response.statusCode === 200) {
          const input = JSON.parse(JSON.parse(body).messages.at(-1).content);
          const choice = JSON.parse(raw).choices[0];
          const answer = choice.message.content;
          calls.push({
            stage: input.stage,
            retry:
              truncated ||
              !!(input.problem || input.repair || input.correction),
            problem:
              input.problem ??
              input.repair?.problem ??
              input.correction?.action,
            answer,
          });
          truncated = choice.finish_reason === "length";
          if (input.stage === "outline") {
            try {
              conceal = JSON.parse(answer).reveal?.subject ?? "";
            } catch {
              conceal = "";
            }
          }
        }
        res.writeHead(response.statusCode ?? 502).end(raw);
      },
    );
    upstream.on("error", () => res.writeHead(502).end());
    upstream.end(body);
  });
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");
  const results = [];
  try {
    const addr = relay.address();
    if (!addr || typeof addr === "string") throw Error("Missing planner relay");
    services.generator.faults.freeVram = 8 * 1024 ** 3;
    services.inspect = (q) =>
      (conceal && q.includes(`: ${conceal}?`)) ||
      q.includes("multiple copies of") ||
      q.includes("clearly visible contradiction")
        ? { answer: "no", observation: "Only the foreground is visible." }
        : {
            answer: "yes",
            observation: "The specified setting fills the view.",
          };
    const studio = await startStudio(
      info.outputPath("library"),
      services.generator.url,
      {
        ...fixtureVision(services.planner),
        KOBOLDCPP_PORT: String(addr.port),
        FILMMAKER_MANAGE_QWEN: "0",
      },
    );
    try {
      const config = await page.request.post(
        `${studio.url}/api/configuration/planner`,
        { data: { provider: "local" } },
      );
      const { provider, localModel } = await config.json();
      expect(provider).toBe("local");
      expect(localModel).toMatch(/qwen4/i);
      page.setDefaultTimeout(60000);
      for (const [i, scenario] of trials.entries()) {
        const start = Date.now();
        const submissions = services.generator.submissions.length;
        calls.length = 0;
        truncated = false;
        conceal = "";
        await page.goto(studio.url);
        await page.getByLabel("Project name").fill(`Trial ${i + 1}`);
        await page.getByRole("button", { name: "Create project" }).click();
        await page.getByRole("button", { name: "Plan from a brief" }).click();
        await page.getByLabel("Scenario").fill(scenario);
        await page.getByLabel("Create missing references with Wan").check();
        const response = page.waitForResponse(
          (r) => r.url().endsWith("/plan"),
          { timeout: trialBudget },
        );
        await page.getByRole("button", { name: "Plan timed beats" }).click();
        const { shots, error } = (await (await response).json()) as {
          shots?: Shot[];
          error?: string;
        };
        if (shots)
          await expect(page.getByLabel("Proposed changes")).toBeVisible();
        const jobs = services.generator.submissions.slice(submissions);
        expect(
          jobs.every((graph) => graph["113"]?.class_type === "SaveImage"),
        ).toBe(true);
        const result = {
          trial: i + 1,
          scenario,
          localModel,
          completed: !!shots?.length && calls.some((c) => c.stage === "verify"),
          error,
          elapsedMs: Date.now() - start,
          simulatedStills: jobs.length,
          calls: calls.length,
          retries: calls.filter((c) => c.retry).length,
          shots: shots?.length,
        };
        await writeFile(
          path.join(output, `${i + 1}.json`),
          JSON.stringify({ result, shots, calls }, null, 2),
        );
        results.push(result);
        console.log(JSON.stringify(result));
      }
    } finally {
      await studio.stop();
    }
  } finally {
    relay.close();
  }
  const completed = results.filter((r) => r.completed).length;
  await writeFile(
    path.join(output, "report.json"),
    JSON.stringify(
      {
        completed,
        planned: trials.length,
        paused: trials.length - completed,
        retries: results.reduce((sum, r) => sum + r.retries, 0),
        target,
        results,
      },
      null,
      2,
    ),
  );
  expect(completed / trials.length).toBeGreaterThanOrEqual(target);
});
