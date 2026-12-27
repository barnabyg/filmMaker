import { expect, type TestInfo } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { frameNumbers, h3Clip } from "./footage.ts";
import { qualifyLongFilm, scoreLongFilm } from "../qualification/long-films.ts";
import { test, beats, plan, type Services } from "./planning-fixture.ts";

test("long film qualification records unsupported briefs without planner or generator access", async () => {
  const info = test.info();
  for (const name of ["cyclist", "courier", "recovery", "mixed"] as const) {
    await qualifyLongFilm(info.outputPath(name), name, "probe");
    const report = JSON.parse(
      await readFile(info.outputPath(name, "result.json"), "utf8"),
    );
    expect(report).toMatchObject({
      status: "unsupported",
      reason: expect.stringMatching(/Automatic unavailable/i),
      videoRenders: 0,
      deliveredSeconds: 0,
    });
    if (name === "courier")
      expect(report.missingControls).toContain("audible ticking");
    if (name === "cyclist")
      expect(report.missingControls).toContain("lamp ignition and persistence");
    if (name === "cyclist")
      expect(report.scenario).toContain(
        "40-second film. At dusk a cyclist parks",
      );
    if (name === "courier")
      expect(report.scenario).toContain(
        "60-second film. A courier tells a watchmaker “This is yours,”",
      );
  }
});

test("long film qualification checks both exports and withholds a verdict until human review", async ({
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
  const draft = await h3Clip(info.outputPath("d.mp4"), "512x288", "blue");
  const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "red");
  for (let n = 2; n <= 9; n++)
    generator.outputOverrides.set(n, n <= 5 ? draft : final);
  const pass = { status: "pass", reason: "Fixture picture and audio agree." };
  const dir = info.outputPath("study");
  const result = await qualifyLongFilm(dir, "cyclist", {
    backend: generator.url,
    planner,
    filmTimeoutMs: 60000,
    reviews: { draft: [pass], final: [pass] },
  });
  expect(result).toMatchObject({
    status: "awaiting review",
    videoRenders: 8,
    generatedSeconds: 81,
    deliveredSeconds: 40,
    generatedPerDeliveredSecond: 2.025,
    interventions: 0,
    peakVramBytes: 6144,
    attempt: "first-pass",
    draft: { media: { width: 512, height: 288, frames: 960 } },
    final: { media: { width: 1024, height: 576, frames: 960 } },
  });
  expect(generator.submissions).toHaveLength(9);
  expect(generator.submissions[3]["136"].inputs.prompt).toMatch(
    /off.*ignites.*lit/,
  );
  expect(generator.submissions[4]["136"].inputs.prompt).toContain(
    "Lamp power is lit",
  );
  const review = JSON.parse(
    await readFile(info.outputPath("study", "review.json"), "utf8"),
  );
  for (const pass of ["draft", "final"]) {
    expect(review[pass]).toMatchObject({
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      watchedWithSound: false,
      criteria: {
        entersFromOutside: "",
        bicycleOutside: "",
        lampLights: "",
        looksBack: "",
        orderedActions: "",
        continuity: "",
        sound: "",
      },
    });
    expect(frameNumbers(info.outputPath("study", `${pass}.mp4`))).toHaveLength(
      960,
    );
    Object.assign(review[pass], {
      watchedWithSound: true,
      reviewSeconds: 45,
      observations: "At 25s the lamp changes.",
    });
    for (const key of Object.keys(review[pass].criteria))
      review[pass].criteria[key] = "pass";
  }
  const evaluate = async () => {
    await writeFile(
      info.outputPath("study", "review.json"),
      JSON.stringify(review),
    );
    return scoreLongFilm(dir);
  };
  await expect(scoreLongFilm(dir)).rejects.toThrow(/incomplete/i);
  review.final.criteria.entersFromOutside = "fail";
  expect(await evaluate()).toMatchObject({
    outcome: "failed",
    disagreements: ["final.entersFromOutside"],
    reviewSeconds: 90,
  });
  review.final.criteria.entersFromOutside = "pass";
  expect(await evaluate()).toMatchObject({
    outcome: "synthetic",
    disagreements: [],
  });
  review.draft.sha256 = review.final.sha256;
  await expect(evaluate()).rejects.toThrow(/match/i);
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
  const draft = await h3Clip(info.outputPath("d.mp4"), "512x288", "blue");
  for (let n = 2; n <= 7; n++) generator.outputOverrides.set(n, draft);
}

test("long film qualification records a paused 60-second delivery without promoting uncertain speech", async ({
  services,
}, info) => {
  await courier(services, info);
  const { generator, planner } = services;
  const result = await qualifyLongFilm(info.outputPath("study"), "courier", {
    backend: generator.url,
    planner,
    filmTimeoutMs: 60000,
    reviews: {
      draft: [{ status: "uncertain", reason: "Could not identify speaker." }],
    },
  });
  expect(result).toMatchObject({
    status: "paused",
    reason: "Could not identify speaker.",
    videoRenders: 6,
    generatedSeconds: 60.75,
    deliveredSeconds: 0,
    attempt: "first-pass",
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
  expect(generator.submissions[1]["136"].inputs.prompt).toContain(
    "This is yours,",
  );
});

test("long film qualification records submitted speech and the final retake in both cost and evidence", async ({
  services,
}, info) => {
  await courier(services, info);
  const { generator, planner } = services;
  const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "red");
  for (let n = 8; n <= 14; n++) generator.outputOverrides.set(n, final);
  const pass = { status: "pass", reason: "All actions present." };
  const result = await qualifyLongFilm(info.outputPath("study"), "courier", {
    backend: generator.url,
    planner,
    filmTimeoutMs: 60000,
    reviews: {
      draft: [pass],
      final: [
        {
          status: "performance",
          reason: "Silent line.",
          shot: 1,
          alternatives: [],
        },
        pass,
      ],
    },
  });
  expect(result).toMatchObject({
    status: "awaiting review",
    attempt: "repaired",
    videoRenders: 13,
    finalRetakes: 1,
    deliveredSeconds: 60,
    final: { media: { frames: 1440 } },
    draft: { media: { frames: 1440 } },
  });
  if (!("submissions" in result)) throw Error("Missing submissions");
  expect(result.submissions).toHaveLength(13);
  expect(
    result.submissions.filter((t) =>
      String(t.graph["136"].inputs.prompt).includes("This is yours,"),
    ).length,
  ).toBe(3);
  expect(generator.submissions).toHaveLength(14);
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
    reviews: {},
  });
  expect(result).toMatchObject({
    status: "failed",
    reason: expect.stringContaining("Setting generation failed"),
    videoRenders: 0,
    deliveredSeconds: 0,
    generatedSeconds: 0,
  });
  expect(generator.submissions).toHaveLength(1);
});

test("long film qualification recovers the same accepted job and counts a repaired draft once", async ({
  services,
}, info) => {
  test.setTimeout(300000);
  const { generator, planner } = services;
  services.reply = (request) =>
    plan(
      request,
      ["parks", "enters", "lights", "looks back"].map((action) => ({
        ...beats[1],
        action,
      })),
    );
  const draft = await h3Clip(info.outputPath("d.mp4"), "512x288", "blue");
  const final = await h3Clip(info.outputPath("f.mp4"), "1024x576", "red");
  for (let n = 2; n <= 10; n++)
    generator.outputOverrides.set(n, n <= 6 ? draft : final);
  const pass = { status: "pass", reason: "Agrees." };
  generator.faults.holdSecond = true;
  const pending = qualifyLongFilm(info.outputPath("study"), "recovery", {
    backend: generator.url,
    planner,
    filmTimeoutMs: 60000,
    reviews: {
      draft: [
        {
          status: "performance",
          shot: 2,
          alternatives: [],
          reason: "Direction reversed.",
        },
        pass,
      ],
      final: [pass],
    },
  });
  try {
    await expect
      .poll(
        () =>
          readFile(info.outputPath("study", "interrupted.json"), "utf8").catch(
            () => "",
          ),
        { timeout: 30000 },
      )
      .toContain('"promptId": "2"');
  } finally {
    generator.release();
    // Wait for studio teardown even if the interruption assertion fails.
    await pending;
  }
  const result = await pending;
  expect(result).toMatchObject({
    status: "awaiting review",
    attempt: "repaired",
    videoRenders: 9,
    generatedSeconds: 91.125,
    recovered: { promptId: "2" },
    directEstimate: { videoRenders: 4, renderMs: expect.any(Number) },
    avoidedFinalRetakes: null,
  });
  expect(generator.submissions).toHaveLength(10);
});
