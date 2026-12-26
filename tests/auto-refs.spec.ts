import { once } from "node:events";
import { createServer } from "node:http";
import { expect, test as base } from "@playwright/test";
import { startGenerator } from "./generator.ts";
import { generateFilm, startStudio } from "./studio.ts";
import { readFile } from "node:fs/promises";
import { playFilm } from "./cyclist.ts";
import { footage } from "./footage.ts";

const rider = {
  subject: "Cyclist",
  role: "Character",
  details: "Yellow coat and white helmet",
};
const station = {
  subject: "Station",
  role: "Setting",
  details: "Stone platform at dusk",
};
const beats = [
  { action: "enters the station", pictures: [rider, station] },
  { action: "sits on the bench", pictures: [rider] },
].map((b) => ({
  ...b,
  scene: "Platform",
  duration: 10,
  profile: "h3-ref2va@1",
  state: [],
}));

type Request = {
  stage: string;
  beats: ((typeof beats)[number] & {
    references?: { imageId: string; role: string }[];
  })[];
  references: { name: string; id: string; details: string }[];
};

function plan({ stage, beats: group, references }: Request, outline = beats) {
  if (stage === "outline") return { facts: "Cyclist at dusk", beats: outline };
  if (stage === "verify") return { issues: [] };
  return {
    shots: group.map(
      ({ action, duration, profile, scene, references: required }) => {
        const pictures =
          outline.find((b) => b.action === action)?.pictures ?? [];
        return {
          action,
          duration,
          profile,
          scene,
          subjects: "Cyclist",
          sound: "Wind",
          framing: "Wide",
          continuity: "Cut",
          dialogue: "",
          startState: "Dusk",
          endState: "Dusk",
          inputs: null,
          continuation: null,
          id: null,
          prompt: {
            references: pictures.map(({ subject, role }, i) => ({
              imageId:
                required?.[i]?.imageId ??
                references.find((r) => r.name === subject)?.id,
              role,
              description: subject,
              retention: "fully_preserved",
              preserve: "Keep colours",
            })),
            summary: action,
            description: `<Subject 1> ${action}${pictures.length === 2 ? " near <Subject 2>" : ""}`,
            style: "Realism",
            soundscape: "Wind",
            music: "None",
          },
        };
      },
    ),
  };
}

const test = base.extend<{
  studio: {
    generator: Awaited<ReturnType<typeof startGenerator>>;
    reply: (request: Request) => unknown;
    restart: () => Promise<void>;
  };
}>({
  studio: async ({ page }, use, info) => {
    const generator = await startGenerator(info.outputPath("backend"));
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
    if (!addr || typeof addr === "string") throw Error("No planner");
    const start = () =>
      startStudio(info.outputPath("library"), generator.url, {
        FILMMAKER_PLANNER_BASE_URL: `http://127.0.0.1:${addr.port}/v1`,
      });
    let app = await start();
    const studio = {
      generator,
      reply: (request: Request): unknown => plan(request),
      async restart() {
        const query = new URL(page.url()).search;
        await app.stop();
        app = await start();
        await page.goto(app.url + query);
      },
    };
    try {
      await page.goto(app.url);
      await page.getByLabel("Project name").fill("Arrival");
      await page.getByRole("button", { name: "Create project" }).click();
      await use(studio);
    } finally {
      await app.stop();
      await generator.stop();
      planner.close();
    }
  },
});

test("stop an impossible H3 assignment before spending time generating images", async ({
  page,
  studio,
}) => {
  const outline = [
    beats[0],
    { ...beats[1], pictures: [rider, { ...rider, subject: "Porter" }] },
  ];
  studio.reply = (req) => plan(req, outline);
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByLabel("Scenario").fill("The cyclist meets the porter.");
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
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Shot 2.*Character.*Cyclist/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Apply proposal" }),
  ).toHaveCount(0);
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
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await expect(button("Apply proposal")).toBeVisible();
  await button("Apply proposal").click();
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
  await button("Open library").click();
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
  await button("Brief").click();
  await button("Plan timed beats").click();
  await expect(button("Apply proposal")).toBeVisible();
  await button("Apply proposal").click();
  await expect(
    page.getByText("Opening image · approach.jpg", { exact: true }),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(1);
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
  await button("Brief").click();
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await expect(
    page.getByRole("alert").filter({ hasText: /Setting generation failed/ }),
  ).toBeVisible({ timeout: 30000 });
  await studio.restart();
  await button("Open library").click();
  await button("Cyclist").click();
  await expect(page.getByLabel("Reference category")).toHaveValue("Character");
  await expect(page.getByLabel("Persistent details")).toHaveValue(
    rider.details,
  );
  await expect(
    page.getByLabel("Reference library").getByText(/Wan.*Character.*seed/i),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(1);
  await button("Close library").click();
  studio.generator.faults.rejectSetting = false;
  // A fresh outline might describe the pictures differently after restart.
  studio.reply = (req) => (req.stage === "outline" ? {} : plan(req));
  await button("Brief").click();
  await page.getByLabel("Create missing references with Wan").check();
  await button("Plan timed beats").click();
  await expect(button("Apply proposal")).toBeVisible();
  expect(studio.generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
    expect.stringContaining(rider.details),
    expect.stringContaining(station.details),
  ]);
  await button("Apply proposal").click();
  await expect(
    page.getByText("Setting · Station", { exact: true }),
  ).toBeVisible();
  await button("Save storyboard").click();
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
  await button("Open library").click();
  for (const [file, subject, category, details] of [
    ["approach", "Station", "Location", "Bright sun and modern glass"],
    ["signal-box", "Harbour", "Character", harbour.details],
    ["rider", rider.subject, "Character", rider.details],
  ]) {
    await page
      .getByLabel("Import reference")
      .setInputFiles(`examples/cyclist/${file}.jpg`);
    await expect(page.getByLabel("Reference name")).toHaveValue(`${file}.jpg`);
    await page.getByLabel("Reference name").fill(subject);
    await page.getByLabel("Reference category").selectOption(category);
    await page.getByLabel("Persistent details").fill(details);
  }
  await button("Close library").click();
  await button("Plan from a brief").click();
  await page
    .getByLabel("Scenario")
    .fill("A cyclist enters the station then waits at the harbour.");
  await page.getByLabel("Create missing references with Wan").check();
  for (let pass = 0; pass < 2; pass++) {
    if (pass) await button("Brief").click();
    await button("Plan timed beats").click();
    await expect(button("Apply proposal")).toBeVisible({ timeout: 30000 });
    const pier = page.getByLabel("Shot changes").getByRole("listitem").nth(1);
    const proposed = pier.getByLabel("Proposed references");
    if (pass) {
      await expect(pier).toContainText("Retained");
      await expect(proposed).toHaveCount(0);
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
    await button("Apply proposal").click();
    await page
      .getByRole("button", { name: /2\. Pier · waits at the harbour/ })
      .click();
    const prompt = page.getByLabel("Render prompt", { exact: true });
    await expect(prompt).toHaveValue(
      /Harbour in <Picture 1>.*Cyclist in <Picture 2>/s,
    );
    await expect(
      page.getByText("Setting · Harbour", { exact: true }),
    ).toBeVisible();
    await button("Open library").click();
    await expect(page.getByLabel("Persistent details")).toHaveValue(
      harbour.details,
    );
    await expect(page.getByLabel("Reference category")).toHaveValue("Location");
    await button("Close library").click();
  }
  await button("Save storyboard").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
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
