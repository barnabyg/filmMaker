import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { generateFilm } from "./studio.ts";
import { playFilm } from "./cyclist.ts";
import { footage } from "./footage.ts";
import { test, beats, rider, station, plan } from "./planning-fixture.ts";
import type { Storyboard } from "../shared/storyboard.ts";
import { effectiveInputs, promptSource } from "../shared/production.ts";

test("local timed replan trims generated descriptions and retains protected shots and overrides", async ({
  page,
  studio,
}) => {
  const outline = [
    "enters the station",
    "checks the clock",
    "waves to the porter",
    "sits on the bench",
  ].map((action) => ({ ...beats[0], action, duration: 5 }));
  studio.reply = (req) => plan(req, outline);
  await planStation(page);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  const endpoint = () =>
    new URL(
      `/api/projects/${new URL(page.url()).searchParams.get("project")}/storyboard`,
      page.url(),
    ).href;
  const board: Storyboard = await (await page.request.get(endpoint())).json();
  const [locked, manual, preserved, editable] = board.shots;
  locked.locked = true;
  manual.manualPrompt = {
    text: manual.prompt.replace("[Shot 1]", "[Shot 1] Hold on the clock."),
    source: promptSource(manual, effectiveInputs(board, manual)),
  };
  preserved.state = { facts: [], applied: "", preserve: true };
  preserved.framing = "Low angle on the platform";
  const link = editable.cast?.[0];
  const portrait = board.cast?.[0].defaultPortraitId;
  const view = board.filmSettings?.[0].setting.defaultViewId;
  if (!link || !portrait || !view) throw Error("Missing fixture references");
  link.costume = "Blue scarf";
  link.portraitId = portrait;
  editable.viewId = view;
  const saved = await page.request.post(endpoint(), { data: board });
  await expect(saved).toBeOK();
  const prior: Storyboard = await saved.json();
  studio.environment.KOBOLDCPP_PORT = new URL(studio.planner).port;
  await studio.restart();
  await expect(
    await page.request.post(
      new URL("/api/configuration/planner", page.url()).href,
      { data: { provider: "local" } },
    ),
  ).toBeOK();
  const seen: Record<string, unknown> = {};
  studio.reply = (req) => {
    seen[req.stage] = req;
    const reply = plan(req, outline);
    // Reproduce Qwen echoing the old shot's asset IDs instead of ref1/ref2.
    if (reply.shots) {
      const inputs = effectiveInputs(board, editable);
      for (const [i, ref] of reply.shots[0].prompt.references.entries())
        ref.imageId = inputs.references[i].imageId;
    }
    return reply;
  };
  await button("Create").click();
  await page
    .getByLabel("Scenario")
    .fill(
      "The cyclist enters, checks the clock, waves and sits on the bench in silence.",
    );
  const response = page.waitForResponse("**/storyboard/plan");
  await button("Plan timed beats").click();
  const result = await response;
  expect((await result.json()).error).toBeUndefined();
  expect(seen.verify).toMatchObject({
    prompts: expect.arrayContaining([
      expect.objectContaining({
        shot: 2,
        prompt: expect.stringContaining("Hold on the clock."),
      }),
    ]),
  });
  for (const stage of ["staging", "outline"]) {
    expect(seen[stage]).toMatchObject({
      shots: [
        { locked: true, prompt: locked.prompt },
        { locked: true, prompt: manual.manualPrompt.text },
        { locked: true, framing: preserved.framing },
        { prompt: "", cast: editable.cast, viewId: editable.viewId },
      ],
      cast: [{ name: "Cyclist" }],
      filmSettings: [{ name: "Station" }],
    });
    const inputs = (seen[stage] as { effectiveInputs: unknown[] })
      .effectiveInputs[3];
    expect(inputs).not.toHaveProperty("cast");
    expect(inputs).not.toHaveProperty("setting");
    expect(inputs).toMatchObject({
      references: effectiveInputs(board, editable).references,
    });
  }
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 3",
  );
  const after: Storyboard = await (await page.request.get(endpoint())).json();
  expect(after.shots.slice(0, 3)).toEqual(prior.shots.slice(0, 3));
  expect(after.shots[3]).toMatchObject({
    cast: editable.cast,
    viewId: editable.viewId,
  });
  expect(after.shots[3].prompt).toContain("subject_definitions:");
});

test("repair a missing first location before creating the planned references", async ({
  page,
  studio,
}) => {
  const fact = {
    subject: "Cyclist",
    attribute: "location",
    start: "",
    change: "enters the station",
    end: "inside",
    reason: "",
  };
  let outlines = 0;
  studio.reply = (request) => {
    if (request.stage !== "outline") return plan(request);
    outlines++;
    const retry = "previous" in request && "problem" in request;
    // The local planner can omit a blank reason when fixing the opening.
    const location = retry
      ? { ...fact, start: "outside", reason: undefined }
      : fact;
    return {
      facts: "The cyclist arrives from outside.",
      beats: [{ ...beats[0], state: [location] }, beats[1]],
    };
  };
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits down.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("button", { name: "Use this plan" }),
  ).toBeVisible();
  expect(outlines).toBe(2);
  expect(studio.generator.submissions).toHaveLength(2);
});

test("a new film keeps one portrait across gestures and cuts until a costume change", async ({
  page,
  studio,
}) => {
  const outline = [
    beats[0],
    {
      ...beats[1],
      scene: "Waiting room",
      pictures: [{ ...rider, details: `${rider.details}, seated, surprised` }],
    },
    {
      ...beats[1],
      action: "takes off the yellow coat",
      pictures: [{ ...rider, details: `${rider.details}, standing again` }],
    },
    {
      ...beats[1],
      action: "waves goodbye",
      pictures: [{ ...rider, details: "Blue shirt and white helmet" }],
    },
  ].map((beat) => ({ ...beat, duration: 5 }));
  const ids: string[] = [];
  studio.reply = (request) => {
    if (request.stage === "outline")
      return {
        facts: "A cyclist takes off a coat.",
        beats: outline.map((beat, i) => ({
          ...beat,
          state: [
            {
              subject: rider.subject,
              attribute: i === 1 ? "expression" : "costume",
              start: ["yellow coat", "neutral", "", ""][i],
              change: ["", "eyes widen", "removes coat", ""][i],
              end: ["", "surprised", "blue shirt", ""][i],
              reason: "",
            },
          ],
        })),
      };
    const result = plan(request, outline);
    if (result.shots)
      for (const shot of result.shots)
        ids.push(shot.prompt.references[0].imageId ?? "");
    return result;
  };
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist sits down, removes a coat and waves.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("button", { name: "Use this plan" }),
  ).toBeVisible();
  expect(ids).toHaveLength(4);
  expect(ids).not.toContain("");
  expect(ids.slice(1, 3)).toEqual([ids[0], ids[0]]);
  expect(ids[3]).not.toEqual(ids[0]);
  expect(studio.generator.submissions).toHaveLength(3);
});

test("review Katya by identity when her H3 picture number changes across cuts", async ({
  page,
  studio,
}) => {
  const sven = { ...rider, subject: "Sven" };
  const katya = { ...rider, subject: "Katya", details: "Red coat" };
  const dungeon = { ...station, subject: "Dungeon" };
  const outline = ["sit down", "look up", "stand up together"].map(
    (action, i) => ({
      ...beats[0],
      duration: 6,
      scene: "Dungeon",
      action,
      pictures: i === 2 ? [katya, sven] : [dungeon, sven, katya],
    }),
  );
  let reviewed: string[] = [];
  studio.reply = (req) => {
    const result = plan(req, outline);
    for (const shot of result.shots ?? []) {
      shot.prompt.description =
        shot.action === "stand up together"
          ? "Katya from <Subject 1> and Sven from <Subject 2> push themselves upright."
          : `In <Subject 1>, Sven from <Subject 2> and Katya from <Subject 3> ${shot.action}.`;
    }
    if (req.stage === "verify") {
      reviewed = req.prompts?.map((p) => p.prompt ?? "") ?? [];
      return {
        ...result,
        coverage: [{ shot: 3, evidence: "<Sven> push themselves upright" }],
      };
    }
    return result;
  };
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "Sven and Katya sit down in the dungeon, look up and stand up together.",
    );
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(page.getByRole("button", { name: "Use this plan" })).toBeVisible(
    { timeout: 30000 },
  );
  expect(reviewed[0]).toContain(
    "In <Dungeon>, Sven from <Sven> and Katya from <Katya>",
  );
  expect(reviewed[2]).toContain("Katya from <Katya> and Sven from <Sven>");
});

async function planStation(page: Page) {
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits on a bench.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(page.getByRole("button", { name: "Use this plan" })).toBeVisible(
    { timeout: 10000 },
  );
}

test("keep an explicitly assigned setting when the generated description omits only its label", async ({
  page,
  studio,
}) => {
  const compiled: string[] = [];
  let expansions = 0;
  studio.reply = (req) => {
    const reply = plan(req);
    if (reply.shots) {
      expansions++;
      reply.shots[0].prompt.description =
        "<Subject 1> enters the station under its stone arch.";
    }
    if (req.prompts) compiled.push(req.prompts[0].prompt ?? "");
    return reply;
  };
  await planStation(page);
  expect(expansions).toBe(1);
  expect(compiled[0]).toContain("<Cyclist> is Cyclist in <Picture ref1>.");
  expect(compiled[0]).toContain("<Station> is Station in <Picture ref2>.");
  expect(compiled[0].split("detailed_description:")[1]).toContain(
    "The shot shows <Station>. <Cyclist> enters the station under its stone arch.",
  );
  expect(studio.generator.submissions).toHaveLength(2);
});

test("one portrait and one setting slot per H3 beat preserve the planned reference order", async ({
  page,
  studio,
}) => {
  studio.reply = (req) => {
    const reply = plan(req);
    if (!reply.beats) return reply;
    return {
      ...reply,
      beats: reply.beats.map(({ pictures, ...beat }) => ({
        ...beat,
        portrait: {
          subject: pictures[0].subject,
          details: pictures[0].details,
        },
        setting: pictures[1]
          ? { subject: pictures[1].subject, details: pictures[1].details }
          : null,
      })),
    };
  };
  await planStation(page);
  expect(studio.generator.submissions).toHaveLength(2);
});

test("stop an impossible H3 assignment before spending time generating images", async ({
  page,
  studio,
}) => {
  const outline = [
    beats[0],
    {
      ...beats[1],
      pictures: [
        rider,
        { ...rider, subject: "Porter" },
        { ...rider, subject: "Guard" },
      ],
    },
  ];
  studio.reply = (req) => plan(req, outline);
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByLabel("Scenario").fill("The cyclist meets the porter.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Shot 2.*Character.*Setting/i }),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(0);
});

test("reject a prompt that quietly assigns a different picture", async ({
  page,
  studio,
}) => {
  studio.reply = (req) => {
    const reply = plan(req);
    if (reply.shots) reply.shots[1].prompt.references[0].imageId = "ref2";
    return reply;
  };
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits down.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Shot 2.*Character.*Cyclist/ }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Use this plan" })).toHaveCount(
    0,
  );
  expect(studio.generator.submissions).toHaveLength(2);
});

test("a Wan opening still starts a continuous move across prompt groups", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByLabel("Project workflow").selectOption("wan-opening@1");
  const opening = {
    subject: "Station entrance",
    role: "Opening image",
    details: "Cyclist in yellow stands in the doorway.",
  };
  const outline = [
    "enters the station",
    "crosses the hall",
    "reaches the gate",
    "opens it",
  ].map((action, i) => ({
    ...beats[0],
    action,
    duration: 5,
    profile: "wan-opening@1",
    pictures: i === 0 ? [opening] : [],
    continuePrevious: i > 0,
  }));
  studio.reply = (req) => {
    const result = plan(req, outline);
    if (!result.shots) return result;
    return {
      shots: result.shots.map((s, i) => ({
        ...s,
        prompt: s.action,
        inputs: { references: req.beats[i].references },
      })),
    };
  };
  await button("Plan from a brief").click();
  await page
    .getByLabel("Scenario")
    .fill("Follow a cyclist through the station in one unbroken move.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await expect(button("Use this plan")).toBeVisible();
  await button("Use this plan").click();
  await expect(
    page.getByText("Opening image · Station entrance", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /4\. Platform · opens it/ }).click();
  await page.getByText("Advanced shot inputs", { exact: true }).click();
  await expect(
    page.getByRole("combobox", { name: "Transition", exact: true }),
  ).toHaveValue("continue");
  await expect(
    page
      .getByRole("combobox", { name: "Source shot", exact: true })
      .locator("option:checked"),
  ).toHaveText(/3\. Platform · reaches the gate/);
  await expect(
    page.getByRole("combobox", { name: "Source frame", exact: true }),
  ).toHaveValue("cut-end");
  expect(studio.generator.submissions).toHaveLength(1);
  await page.getByRole("button", { name: /1\. Platform · enters/ }).click();
  await button("Manage images").click();
  await expect(page.getByLabel("Reference category")).toHaveValue(
    "Opening image",
  );
  await page
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/approach.jpg");
  await expect(page.getByLabel("Reference name")).toHaveValue("approach.jpg");
  await button("Use as opening image").click();
  await expect(
    page.getByText("Opening image · approach.jpg", { exact: true }),
  ).toBeVisible();
  await button("Create").click();
  await button("Plan timed beats").click();
  await expect(button("Use this plan")).toBeVisible();
  await button("Use this plan").click();
  await expect(
    page.getByText("Opening image · approach.jpg", { exact: true }),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(1);
});

test("guided planning rechecks an ambiguous reference on retry after restart", async ({
  page,
  studio,
}) => {
  const { generator } = studio;
  generator.faults.dropResponse = true;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Create").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits down.");
  await button("Storyboard").click();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  const guided = async () => {
    await button("Create").click();
    await page.getByText("Planning options", { exact: true }).click();
    await page.getByLabel("Create missing references with Wan").check();
    await button("Plan timed beats").click();
  };
  await guided();
  await expect(
    page.getByRole("alert").filter({ hasText: /reference generation failed/i }),
  ).toBeVisible({ timeout: 30000 });
  await studio.restart();
  await guided();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /No matching job|reference generation failed/i }),
  ).toBeVisible({ timeout: 30000 });
  expect(generator.submissions).toHaveLength(1);
  generator.faults.dropResponse = false;
  generator.faults.revealHistory = true;
  await button("Plan timed beats").click();
  await expect(button("Use this plan")).toBeVisible({ timeout: 30000 });
  expect(generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
    expect.stringContaining(rider.details),
    expect.stringContaining(station.details),
  ]);
});

test("save the first assigned image even when the second fails", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  studio.generator.faults.rejectSetting = true;
  await button("Plan from a brief").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station and sits down.");
  await button("Storyboard").click();
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await button("Create").click();
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Setting generation failed/ }),
  ).toBeVisible({ timeout: 30000 });
  await studio.restart();
  await button("Storyboard").click();
  await button("Manage images").click();
  await expect(button("Cyclist")).toHaveCount(0);
  expect(studio.generator.submissions).toHaveLength(1);
  await button("Close images").click();
  studio.generator.faults.rejectSetting = false;
  // A fresh outline might describe the pictures differently after restart.
  studio.reply = (req) => (req.stage === "outline" ? {} : plan(req));
  await button("Create").click();
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await expect(button("Use this plan")).toBeVisible();
  expect(studio.generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
    expect.stringContaining(rider.details),
    expect.stringContaining(station.details),
  ]);
  await button("Use this plan").click();
  await expect(
    page.getByText("Setting · Station", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 2",
  );
  await page.reload();
  await expect(
    page.getByText("Character · Cyclist", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Setting · Station", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /2\. Platform · sits on the bench/ })
    .click();
  await expect(
    page.getByText("Character · Cyclist", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Setting · Station", { exact: true }),
  ).toHaveCount(0);
});

test("use the matching portrait among unrelated images and bind places in picture order on replan", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const harbour = {
    subject: "Harbour",
    role: "Setting",
    details: "Wooden jetty at dusk",
  };
  const outline = [
    beats[0],
    {
      ...beats[1],
      scene: "Pier",
      action: "waits at the harbour",
      pictures: [harbour, rider],
    },
  ];
  studio.reply = (req) => plan(req, outline);
  await button("Manage images").click();
  for (const [file, subject, category, details] of [
    ["approach", "Station", "Prop", "Bright sun and modern glass"],
    ["signal-box", "Harbour", "Style", harbour.details],
    ["rider", rider.subject, "Costume", rider.details],
  ]) {
    await page
      .getByLabel("Import reference")
      .setInputFiles(`examples/cyclist/${file}.jpg`);
    await expect(page.getByLabel("Reference name")).toHaveValue(`${file}.jpg`);
    await page.getByLabel("Reference name").fill(subject);
    await page.getByLabel("Reference category").selectOption(category);
    await page.getByLabel("Persistent details").fill(details);
  }
  await button("Close images").click();
  await button("Cast").click();
  await button("Create film-only character").click();
  await page.getByRole("dialog").getByLabel("Name").fill("Cyclist");
  await button("Cyclist").click();
  await button("Add member").click();
  await button("Close Cast").click();
  await button("Plan from a brief").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station then waits at the harbour.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  for (let pass = 0; pass < 2; pass++) {
    if (pass) await button("Create").click();
    await button("Plan timed beats").click();
    await expect(button("Use this plan")).toBeVisible({ timeout: 30000 });
    const pier = page.getByLabel("Shot changes").getByRole("listitem").nth(1);
    const proposed = pier.getByLabel("Proposed references");
    if (pass) {
      await expect(pier).toContainText("Retained");
      await expect(proposed).toContainText(
        /1 · Setting.*Harbour.*2 · Character.*Cyclist/s,
      );
    } else {
      await expect(proposed).toContainText(
        /1 · Setting.*Harbour.*2 · Character.*Cyclist/s,
      );
      await expect(
        proposed.getByRole("img", { name: "Harbour" }),
      ).toBeVisible();
    }
    expect(studio.generator.submissions.map((g) => g["5"].inputs.text)).toEqual(
      [
        expect.stringContaining(station.details),
        expect.stringContaining(harbour.details),
      ],
    );
    await button("Use this plan").click();
    await page
      .getByRole("button", { name: /2\. Pier · waits at the harbour/ })
      .click();
    const prompt = page.getByLabel("Render prompt", { exact: true });
    await expect(prompt).toHaveValue(
      /Harbour in <Picture 1>.*Cyclist in <Picture 2>/s,
    );
    await expect(
      page.getByText(/^Setting · Harbour · [a-f0-9]{8}$/),
    ).toBeVisible();
  }
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 2",
  );
  const { generator } = studio;
  generator.outputOverrides.set(3, footage("blue", 10, true));
  generator.outputOverrides.set(4, footage("red", 10, true));
  await generateFilm(page);
  await playFilm(page);
  expect(generator.submissions).toHaveLength(4);
  const portrait = await readFile("examples/cyclist/rider.jpg");
  for (const [shot, index] of [
    [2, "137"],
    [3, "139"],
  ] as const) {
    const graph = generator.submissions[shot];
    const image = String(graph[index].inputs.image);
    expect(generator.inputs.get(image)?.equals(portrait)).toBe(true);
  }
});

test("the generated H3 portrait follows a proposed principal across cuts", async ({
  page,
  studio,
}) => {
  studio.reply = (request) => ({
    ...plan(
      request,
      beats.map((beat) => ({
        ...beat,
        cast: [{ memberId: "cyclist", principal: true }],
      })),
    ),
    additions: [{ id: "cyclist", name: "Cyclist" }],
  });
  await planStation(page);
  await page.getByRole("button", { name: "Use this plan" }).click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await page.reload();
  await page.getByRole("button", { name: "Storyboard", exact: true }).click();
  await expect(
    page.getByText(/Cyclist · Character · <Picture 1>/),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(2);
});

test("changing camera angle reuses the chosen Cast portrait without generating another", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Manage images").click();
  await page
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/rider.jpg");
  await expect(button("rider.jpg")).toBeVisible();
  await button("Close images").click();
  await button("Cast").click();
  await button("Create film-only character").click();
  await page.getByRole("dialog").getByLabel("Name").fill("Cyclist");
  await button("rider.jpg").click();
  await page
    .getByLabel("Default portrait")
    .selectOption({ label: "rider.jpg" });
  await button("Add member").click();
  await button("Close Cast").click();
  studio.reply = (request) =>
    plan(
      request,
      beats.map((beat, i) => ({
        ...beat,
        cast: [{ memberId: request.cast?.[0]?.id, principal: true }],
        pictures: [{ ...rider, details: i ? "Reverse angle" : rider.details }],
      })),
    );
  await planStation(page);
  expect(studio.generator.submissions).toHaveLength(0);
  await expect(page.getByLabel("Shot changes")).toContainText("rider.jpg");
});

test("guided planning maps two Cast portraits by name before generating only the setting", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Manage images").click();
  await page.getByLabel("Import reference").drop({
    files: ["examples/cyclist/rider.jpg", "examples/cyclist/approach.jpg"],
  });
  await expect(button("approach.jpg")).toBeVisible();
  await button("Close images").click();
  await button("Cast").click();
  for (const [name, image] of [
    ["Cyclist", "rider.jpg"],
    ["Porter", "approach.jpg"],
  ]) {
    await button("Create film-only character").click();
    await page.getByRole("dialog").getByLabel("Name").fill(name);
    await button(image).click();
    await page.getByLabel("Default portrait").selectOption({ label: image });
    await button("Add member").click();
  }
  await button("Close Cast").click();
  studio.reply = (request) =>
    plan(
      request,
      beats.map((beat) => ({
        ...beat,
        pictures: [{ ...rider, subject: "Porter" }, ...beat.pictures],
        cast: request.cast?.map((m, i) => ({
          memberId: m.id,
          principal: i === 0,
        })),
      })),
    );
  await button("Plan from a brief").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station with a porter and sits down.");
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await expect(button("Use this plan")).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(1);
  await button("Use this plan").click();
  await expect(
    page.getByText("Porter · Character · <Picture 1> · approach.jpg").first(),
  ).toBeVisible();
  await expect(
    page.getByText("Cyclist · Character · <Picture 2> · rider.jpg").first(),
  ).toBeVisible();
});
