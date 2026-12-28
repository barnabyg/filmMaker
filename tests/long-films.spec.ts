import { expect, type TestInfo } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { frameNumbers, h3Clip } from "./footage.ts";
import { qualifyLongFilm } from "../qualification/long-films.ts";
import { test, beats, plan, type Services } from "./planning-fixture.ts";
import { runQualification } from "./run-qualification.ts";

test("cyclist delivers one unattended direct final without review or a draft", async ({
  services,
}, info) => {
  test.setTimeout(300000);
  const { generator, planner } = services;
  services.reply = (request) => {
    const result = plan(
      request,
      [
        "parks the bike outside",
        "enters the signal box",
        "lights a lamp",
        "looks back at the bicycle",
      ].map((action) => ({ ...beats[1], action })),
    );
    if (result.moments) result.moments[2].kind = "change";
    if (result.beats)
      return {
        ...result,
        beats: result.beats.map((b, i) => ({
          ...b,
          state:
            i >= 2
              ? [
                  {
                    subject: "Lamp",
                    attribute: "power",
                    start: i === 2 ? "off" : "",
                    change: i === 2 ? "ignites" : "",
                    end: i === 2 ? "lit" : "",
                  },
                ]
              : [],
        })),
      };
    return result;
  };

  const final = await h3Clip(info.outputPath("f.mp4"), "512x288", "red");
  for (let n = 2; n <= 5; n++) generator.outputOverrides.set(n, final);
  const dir = info.outputPath("study");
  const result = await qualifyLongFilm(dir, "cyclist", {
    backend: generator.url,
    planner,
    filmTimeoutMs: 60000,
  });
  expect(result).toMatchObject({
    status: "delivered",
    scenario:
      "At dusk a cyclist parks outside a signal box, enters, lights a lamp and looks back at the bicycle.",
    videoRenders: 4,
    referenceRenders: 1,
    generatedSeconds: 40.5,
    deliveredSeconds: 40,
    generatedPerDeliveredSecond: 1.0125,
    interventions: 0,
    evaluationSeconds: 0,
    peakVramBytes: 6144,
    state: {
      current: {
        delivery: { direct: true, review: false },
        board: { brief: { runtime: 40 } },
      },
    },
    final: { media: { width: 512, height: 288, frames: 960 } },
  });
  expect(generator.submissions).toHaveLength(5);
  for (const graph of generator.submissions.slice(1))
    expect(graph["136"].inputs).toMatchObject({ width: 512, height: 288 });
  expect(frameNumbers(info.outputPath("study", "final.mp4"))).toHaveLength(960);
  expect(
    JSON.parse(await readFile(info.outputPath("study", "result.json"), "utf8")),
  ).toMatchObject({
    status: "delivered",
    environment: { fixture: true },
    submissions: expect.any(Array),
  });
  expect(generator.submissions[3]["136"].inputs.prompt).toMatch(
    /off.*ignites.*lit/,
  );
  expect(generator.submissions[4]["136"].inputs.prompt).toContain(
    "Lamp power is lit",
  );
});

async function courier(services: Services, info: TestInfo) {
  test.setTimeout(300000);
  const { generator } = services;
  services.reply = (request) => {
    const result = plan(
      request,
      [
        "courier speaks",
        "hands over a red box",
        "leaves",
        "watchmaker looks around",
        "opens the box",
        "discovers the ticking watch",
      ].map((action) => ({ ...beats[1], action })),
    );
    if (result.moments)
      for (const i of [1, 4]) result.moments[i].kind = "change";
    return request.stage === "outline"
      ? {
          ...result,
          beats: result.beats?.map((b, i) => ({
            ...b,
            state: [
              ...(i === 1 || i === 4
                ? [
                    {
                      subject: "Box",
                      attribute: "owner",
                      start: i === 1 ? "courier" : "",
                      change: i === 1 ? "passes to watchmaker" : "",
                      end: i === 1 ? "watchmaker" : "",
                    },
                  ]
                : []),
              ...(i === 4
                ? [
                    {
                      subject: "Box",
                      attribute: "lid",
                      start: "closed",
                      change: "lifts",
                      end: "open",
                    },
                  ]
                : []),
            ],
          })),
          deliveries: [
            {
              line: 1,
              shot: 1,
              speaker: "Courier",
              language: "English",
              offScreen: false,
            },
          ],
        }
      : result;
  };

  const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "blue");
  for (let n = 2; n <= 7; n++) generator.outputOverrides.set(n, final);
}

test("courier preserves speech and transfer in a single 60-second direct pass", async ({
  services,
}, info) => {
  await courier(services, info);
  const { generator, planner } = services;
  const result = await qualifyLongFilm(
    info.outputPath("study"),
    "courier",
    {
      backend: generator.url,
      planner,
      filmTimeoutMs: 60000,
    },
    "high",
  );
  expect(result).toMatchObject({
    status: "delivered",
    videoRenders: 6,
    generatedSeconds: 60.75,
    deliveredSeconds: 60,
    final: { media: { width: 1024, height: 576, frames: 1440 } },
    state: {
      current: {
        board: {
          brief: {
            performances: [{ speaker: "Courier", text: "This is yours," }],
          },
        },
      },
    },
  });
  expect(generator.submissions).toHaveLength(7);
  const prompts = generator.submissions
    .slice(1)
    .map((g) => g["136"].inputs.prompt);
  expect(prompts[1]).toContain("passes to watchmaker");
  expect(prompts[2]).toContain("leaves");
  expect(prompts[4]).toMatch(
    /opens the box.*Box owner is watchmaker.*closed.*lifts.*open/s,
  );
  expect(prompts[5]).toContain("discovers the ticking watch");
  expect(generator.submissions[1]["136"].inputs.prompt).toContain(
    "This is yours,",
  );
});

test("legacy Automatic reports still check both reviewed files and keep synthetic results separate", async () => {
  test.setTimeout(300000);
  const info = test.info();
  const pair = async (name: string, id: number) => {
    const sha256 = createHash("sha256").update(name).digest("hex");
    await writeFile(info.outputPath(`${name}.mp4`), name);
    const media = { cutId: id, sha256 };
    return {
      media,
      cut: {
        id,
        repair: { passed: "yes" },
        automatic: { qualification: "fixture" },
      },
      review: {
        ...media,
        watchedWithSound: true,
        reviewSeconds: 45,
        observations: "At 25s the lamp changes.",
        criteria: {
          entersFromOutside: "pass",
          bicycleOutside: "pass",
          lampLights: "pass",
          looksBack: "pass",
          orderedActions: "pass",
          continuity: "pass",
          sound: "pass",
        },
      },
    };
  };
  const draft = await pair("draft", 1);
  const final = await pair("final", 2);
  await writeFile(
    info.outputPath("result.json"),
    JSON.stringify({
      name: "cyclist",
      status: "awaiting review",
      interventions: 0,
      elapsedMs: 1000,
      environment: { fixture: true },
      state: { retained: draft.cut, current: final.cut },
      draft: draft.media,
      final: final.media,
    }),
  );
  await writeFile(
    info.outputPath("review.json"),
    JSON.stringify({ draft: draft.review, final: final.review }),
  );
  const report = () =>
    runQualification(["qualification/report-long.ts", info.outputDir], 60000);
  await report();
  expect(
    JSON.parse(await readFile(info.outputPath("report.json"), "utf8")),
  ).toMatchObject({ outcome: "synthetic", totalSeconds: 91 });
  await writeFile(info.outputPath("draft.mp4"), "changed");
  await expect(report()).rejects.toThrow(
    /must match the verified automatic draft/,
  );
});

test("an interrupted long film keeps accepted jobs separate from verified delivery", async ({
  services,
}, info) => {
  await courier(services, info);
  const { generator, planner } = services;
  generator.faults.holdHistory = 3;
  try {
    const result = await qualifyLongFilm(
      info.outputPath("study"),
      "courier",
      {
        backend: generator.url,
        planner,
        filmTimeoutMs: 15000,
      },
      "high",
    );
    expect(result).toMatchObject({
      status: "interrupted",
      interventions: null,
      reason: expect.stringContaining("timed out"),
      costIncomplete: true,
      videoRenders: 2,
      generatedSeconds: 10.125,
      deliveredSeconds: 0,
    });
    expect(generator.submissions).toHaveLength(3);
  } finally {
    generator.release();
  }
});

test("long film qualification reports a failed reference job without submission retries", async ({
  services,
}, info) => {
  const { generator, planner } = services;
  services.reply = (request) =>
    plan(
      request,
      ["parks", "enters", "lights", "looks back"].map((action) => ({
        ...beats[0],
        action,
      })),
    );
  generator.faults.rejectSetting = true;
  const result = await qualifyLongFilm(info.outputPath("study"), "cyclist", {
    backend: generator.url,
    planner,
    filmTimeoutMs: 60000,
  });
  expect(result).toMatchObject({
    status: "failed",
    reason: expect.stringContaining("Setting generation failed"),
    costIncomplete: true,
    referenceRenders: 1,
    videoRenders: 0,
    deliveredSeconds: 0,
    generatedSeconds: 0,
  });
  expect(generator.submissions).toHaveLength(1);
});
