import { expect, type Page } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import type { WorkflowGraph } from "../server/generator.ts";
import type { Take } from "../shared/types.ts";
import { openStandaloneTestRender, startStudio } from "../tests/studio.ts";

import {
  planned,
  passes,
  profile,
  sample,
  type Attempt,
} from "./h3-protocol.ts";
export { sample, type Attempt } from "./h3-protocol.ts";

async function submit(
  page: Page,
  backend: string,
  attempt: Attempt,
  timeoutMs?: number,
) {
  const stop = new AbortController();
  const start = performance.now();
  const samples = sample(backend, attempt, stop.signal);
  try {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith("/takes") && r.request().method() === "POST",
        { timeout: timeoutMs ?? 120000 },
      ),
      page.getByRole("button", { name: "Render test take" }).click(),
    ]);
    if (!response.ok()) throw Error(await response.text());
    const submitted: Take = await response.json();
    attempt.take = submitted;
    await expect
      .poll(
        async () => {
          // Poll outside Playwright's retained response cache on long GPU jobs.
          const takes: Take[] = await (
            await fetch(response.url(), { signal: AbortSignal.timeout(30000) })
          ).json();
          attempt.take = takes.find((t) => t.id === submitted.id);
          return attempt.take?.status;
        },
        { timeout: timeoutMs ?? 90 * 60 * 1000, intervals: [300, 1000, 2000] },
      )
      .toMatch(/^(ready|failed|review|cancelled|blocked)$/);
  } finally {
    attempt.elapsedMs = Math.round(performance.now() - start);
    stop.abort();
    await samples;
  }
}

export async function submittedReferences(
  page: Page,
  backend: string,
  graph: WorkflowGraph,
  loaders = ["137", "139"],
) {
  return Promise.all(
    loaders.map(async (id) => {
      const name = String(graph[id].inputs.image);
      const response = await page.request.get(`${backend}/view`, {
        params: {
          filename: path.posix.basename(name),
          subfolder: path.posix.dirname(name),
          type: "input",
        },
        failOnStatusCode: true,
      });
      return createHash("sha256")
        .update(await response.body())
        .digest("hex");
    }),
  );
}

export async function capturePairs(
  page: Page,
  backend: string,
  dir: string,
  environment?: object,
  timeoutMs?: number,
) {
  await mkdir(dir);
  const attempts: Attempt[] = [];
  const template = JSON.parse(
    await readFile("profiles/h3-ref2va-v1.json", "utf8"),
  );
  const write = () =>
    writeFile(
      path.join(dir, "run.json"),
      JSON.stringify(
        {
          profile,
          template,
          shots: planned,
          passes,
          backend,
          environment,
          attempts,
        },
        null,
        2,
      ),
    );
  await write();
  const studio = await startStudio(path.join(dir, "library"), backend);
  try {
    page.setDefaultTimeout(30000);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(studio.url);
    await page.getByLabel("Project name").fill("H3 size study");
    await page.getByRole("button", { name: "Create project" }).click();
    await openStandaloneTestRender(page);
    await page.getByLabel("Workflow", { exact: true }).selectOption(profile);
    for (const [role, file] of [
      ["character", "rider.jpg"],
      ["setting", "signal-box.jpg"],
    ]) {
      await page
        .getByLabel(`Import ${role} image`)
        .setInputFiles(path.resolve("examples/cyclist", file));
      await expect(
        page.getByRole("img", { name: `Selected ${role} image` }),
      ).toBeVisible();
    }
    await page.getByLabel("Generated length").selectOption("10");
    for (const shot of planned) {
      await page
        .getByRole("textbox", { name: "Shot prompt", exact: true })
        .fill(shot.prompt);
      await page.getByLabel("Seed", { exact: true }).fill(String(shot.seed));
      for (const { pass, preset, width, height } of passes) {
        await page.getByLabel("Test render size").selectOption(preset);
        const attempt: Attempt = {
          shot: shot.id,
          pass,
          id: randomUUID(),
          elapsedMs: 0,
          samples: 0,
        };
        attempts.push(attempt);
        try {
          await submit(page, backend, attempt, timeoutMs);
          const take = attempt.take;
          if (!take) throw Error("Missing take");
          const job = take.submission?.promptId;
          if (job) {
            const history = await (
              await page.request.get(`${backend}/history/${job}`)
            ).json();
            attempt.graph = history[job]?.prompt?.[2];
            if (attempt.graph)
              attempt.referenceHashes = await submittedReferences(
                page,
                backend,
                attempt.graph,
              );
          }
          if (take.status !== "ready") throw Error(take.error ?? take.status);
          const src = `/api/takes/${take.id}/media`;
          const media = await page.request.get(studio.url + src, {
            timeout: timeoutMs ?? 120000,
            failOnStatusCode: true,
          });
          const file = `${attempt.id}.mp4`;
          await writeFile(path.join(dir, file), await media.body());
          await media.dispose();
          attempt.file = file;
          expect(take.media).toMatchObject({
            width,
            height,
            frames: 243,
            fps: 24,
          });
          const video = page.getByLabel("Take player");
          await expect(video).toHaveAttribute("src", src, { timeout: 30000 });
          await video.evaluate((v: HTMLVideoElement) => {
            v.muted = true;
            void v.play();
          });
          await expect
            .poll(
              () => video.evaluate((v: HTMLVideoElement) => v.currentTime),
              { timeout: 30000 },
            )
            .toBeGreaterThan(0);
          await video.evaluate((v: HTMLVideoElement) => v.pause());
        } catch (error) {
          attempt.failure = (error as Error).message;
          if (
            !attempt.take ||
            !["failed", "ready"].includes(attempt.take.status)
          )
            throw error;
        } finally {
          await write();
        }
      }
    }
  } finally {
    await studio.stop();
  }
  const clips = attempts
    .filter((a) => !a.failure)
    .map(({ shot, file }) => {
      const brief = planned.find((s) => s.id === shot);
      return {
        file,
        shot,
        action: brief?.action,
        sound: brief?.sound,
        line: brief?.line,
        scores: {
          identity: "",
          framing: "",
          motion: "",
          direction: "",
          timing: "",
          sound: "",
          usability: "",
        },
        reviewSeconds: null,
        observations: "",
      };
    })
    .sort((a, b) => String(a.file).localeCompare(String(b.file)));
  await writeFile(
    path.join(dir, "review.json"),
    JSON.stringify({ clips, retries: [] }, null, 2),
  );
}
