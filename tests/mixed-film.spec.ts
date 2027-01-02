import { desktop } from "./desktop.ts";
import { readFileSync } from "node:fs";
import { cyclistPrompt } from "./h3-draft.ts";
import { expect, test } from "@playwright/test";
import { footage } from "./footage.ts";
import { once } from "node:events";
import { createServer } from "node:http";
import { startGenerator } from "./generator.ts";
import { audioPeaks, planCyclist, playFilm } from "./cyclist.ts";
import {
  openStandaloneTestRender,
  generateFilm,
  startStudio,
} from "./studio.ts";

test("the saved 5/5/10 cyclist plan exports silent Wan shots in order and an independent H3 shot with sound after the browser leaves", async ({
  browser,
  request,
}, info) => {
  const generator = await startGenerator(
    info.outputPath("generator"),
    false,
    true,
  );
  // Distinct boundary fixtures make reversed shots and lost or misplaced H3 audio observable.
  for (const [i, color] of ["red", "lime", "blue"].entries())
    generator.outputOverrides.set(
      i + 1,
      footage(color, i === 2 ? 10 : 5, i === 2),
    );
  const planner = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const context = JSON.parse(JSON.parse(body).messages.at(-1).content);
    if (
      context.references.length !== 3 ||
      !context.brief.scenario.includes("green workshop door")
    ) {
      res.writeHead(400).end();
      return;
    }
    const imageId = (name: string) =>
      context.references.find((r: { name: string }) => r.name === name).id;
    const shots = ["Approach", "Dismount", "Interior"].map((action, i) => ({
      action,
      profile: i === 2 ? "h3-ref2va@1" : "wan-opening@1",
      prompt:
        i === 2
          ? {
              ...cyclistPrompt(imageId("rider.jpg"), imageId("approach.jpg")),
              summary: "<Subject 1> arrives.",
            }
          : action,
      inputs:
        i === 2
          ? null
          : {
              references:
                i === 0
                  ? [
                      {
                        role: "Opening image",
                        imageId: imageId("approach.jpg"),
                      },
                    ]
                  : [],
            },
      continuation: i === 1 ? { sourceShot: 1, frame: "cut-end" } : null,
      duration: i === 2 ? 10 : 5,
      subjects: "Cyclist",
      framing: "Wide",
      sound: i === 2 ? "Footsteps" : "",
      startState: "",
      endState: "",
      continuity: "",
      dialogue: "",
    }));
    res.end(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ shots }) } }],
      }),
    );
  });
  planner.listen(0, "127.0.0.1");
  await once(planner, "listening");
  const addr = planner.address();
  if (!addr || typeof addr === "string") throw Error("Planner did not listen");
  const studio = await startStudio(info.outputPath("library"), generator.url, {
    FILMMAKER_PLANNER_BASE_URL: `http://127.0.0.1:${addr.port}/v1`,
    FILMMAKER_PLANNER_API_KEY: "",
  });
  try {
    let page = await browser.newPage({ viewport: desktop });
    await planCyclist(page, studio.url, "approach.jpg");
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const choose = button("Choose setting for shot 3");
    await expect(choose).toContainText("<Picture 2>");
    await button("Reverse input order").click();
    await expect(choose).toContainText("<Picture 1>");
    await expect(page.getByLabel("Render prompt", { exact: true })).toHaveValue(
      /cyclist in yellow in <Picture 2>/,
    );
    await button("Reverse input order").click();
    await choose.press("Enter");
    const picker = page.getByRole("dialog", {
      name: "Choose setting for shot 3",
    });
    await expect(picker.getByText("Used in shots 1, 3")).toBeVisible();
    await button("rider.jpg").click();
    await expect(button("Use as setting")).toBeDisabled();
    await button("signal-box.jpg").click();
    await button("Use as setting").press("Enter");
    await expect(choose).toBeFocused();
    await expect(choose).toContainText("signal-box.jpg");
    await button("Save storyboard").click();
    await expect(page.getByLabel("Storyboard status")).toContainText(
      "Saved revision 2",
    );
    planner.close();
    await page.reload();
    await button("Storyboard").click();
    await expect(button("Choose opening image for shot 1")).toContainText(
      "approach.jpg",
    );
    await page.getByRole("button", { name: /^2\./ }).click();
    await expect(page.getByText(/Wan continuation from shot 1/)).toBeVisible();
    await page.getByText("Advanced shot inputs", { exact: true }).click();
    const extra = page.getByLabel("Opening image input");
    await extra.selectOption({ label: "approach.jpg" });
    await button("Check storyboard").click();
    await expect(
      page.getByText(/A continuation uses its source frame/).first(),
    ).toBeVisible();
    expect(generator.submissions).toHaveLength(0);
    await extra.selectOption("");
    await page.getByRole("button", { name: /^3\./ }).click();
    await expect(page.getByAltText("Character · rider.jpg")).toBeVisible();
    await expect(choose).toContainText("signal-box.jpg");
    const url = page.url(),
      projectId = new URL(url).searchParams.get("project");
    await generateFilm(page);
    await expect.poll(() => generator.submissions.length).toBe(1);
    await page.context().close();
    generator.release();
    await expect
      .poll(
        async () =>
          (
            await (
              await request.get(`${studio.url}/api/projects/${projectId}/films`)
            ).json()
          ).latest?.status,
        { timeout: 90000 },
      )
      .toBe("ready");
    page = await browser.newPage({ viewport: desktop });
    try {
      await page.goto(url);
      await playFilm(page);
      for (const [i, graph] of generator.submissions.entries()) {
        expect(graph[i === 2 ? "136" : "7"].inputs).toMatchObject({
          width: 512,
          height: 288,
        });
      }
      const [opening, continuation, interior] = generator.submissions;
      const uploaded = (name: unknown) => generator.inputs.get(String(name));
      const matches = (name: unknown, file: string) =>
        uploaded(name)?.equals(readFileSync(`examples/cyclist/${file}`));
      expect(matches(opening["15"].inputs.image, "approach.jpg")).toBe(true);
      expect(uploaded(continuation["15"].inputs.image)?.length).toBeGreaterThan(
        0,
      );
      expect(matches(continuation["15"].inputs.image, "approach.jpg")).toBe(
        false,
      );
      for (const [i, file] of ["rider.jpg", "signal-box.jpg"].entries()) {
        const [loader] = interior["136"].inputs[
          `ref_images.ref_image_${i}`
        ] as [string, number];
        expect(matches(interior[loader].inputs.image, file)).toBe(true);
      }
      const colors = await page
        .getByLabel("Film player")
        .evaluate(async (video: HTMLVideoElement) => {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 1;
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (!ctx) throw Error("Missing canvas");
          const colors = [];
          for (const seconds of [2, 7, 15]) {
            // A completed seek can still expose the preceding shot to canvas.
            // Sample only after Chrome presents a frame at the requested time.
            await new Promise<void>((done, reject) => {
              const timer = setTimeout(() => {
                video.cancelVideoFrameCallback(callback);
                reject(Error(`No film frame presented at ${seconds} s`));
              }, 15000);
              const presented: VideoFrameRequestCallback = (_, frame) => {
                if (Math.abs(frame.mediaTime - seconds) > 0.1) {
                  callback = video.requestVideoFrameCallback(presented);
                  return;
                }
                clearTimeout(timer);
                done();
              };
              let callback = video.requestVideoFrameCallback(presented);
              video.currentTime = seconds;
            });
            ctx.drawImage(
              video,
              video.videoWidth / 2,
              video.videoHeight / 2,
              1,
              1,
              0,
              0,
              1,
              1,
            );
            colors.push(
              Array.from(ctx.getImageData(0, 0, 1, 1).data)
                .slice(0, 3)
                .map((v) => v > 200),
            );
          }
          return colors;
        });
      expect(colors).toEqual([
        [true, false, false],
        [false, true, false],
        [false, false, true],
      ]);
      const peaks = await audioPeaks(page);
      expect(peaks[0]).toBeLessThan(0.001);
      expect(peaks[1]).toBeLessThan(0.001);
      expect(peaks[2]).toBeGreaterThan(0.05);
      await openStandaloneTestRender(page);
      await page
        .getByRole("button", { name: "Take 2 · ready", exact: true })
        .click();
      await expect(page.getByText(/Source frame 79 of take/)).toBeVisible();
    } finally {
      await page.context().close();
    }
  } finally {
    generator.release();
    await studio.stop();
    await generator.stop();
    if (planner.listening) planner.close();
  }
});
