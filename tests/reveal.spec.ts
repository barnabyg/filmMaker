import { expect, type Page } from "@playwright/test";
import { h3Clip } from "./footage.ts";
import {
  test,
  plan,
  beats,
  rider,
  mockDraft,
  type Studio,
} from "./planning-fixture.ts";

const scenario =
  "A cyclist receives a red box, opens it and finds a pocket watch.";
const box = {
  subject: "Red box",
  role: "Setting",
  details: "a closed red lid",
};
const outline = [
  { ...beats[0], action: "receives a closed box", pictures: [box] },
  { ...beats[1], action: "finds a pocket watch", pictures: [rider] },
];
const visible = {
  answer: "yes",
  observation: "A silver watch lies beside the box.",
};
const hidden = { answer: "no", observation: "Only a red lid is visible." };
const lid = { answer: "yes", observation: "A closed red lid fills the frame." };

function watch(request: Parameters<typeof plan>[0]) {
  const reply = plan(
    request,
    request.stage === "expand" && request.beats.length === 1
      ? [{ ...outline[0], action: request.beats[0].action }]
      : outline,
  );
  return reply;
}
async function begin(page: Page, studio: Studio) {
  studio.reply = watch;
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByLabel("Scenario").fill(scenario);
}
async function propose(page: Page) {
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
}

// Only the separately qualified Automatic path can replace a rejected still.
async function beginAutomatic(page: Page, studio: Studio) {
  await page.waitForURL(/project=/);
  studio.environment.NODE_OPTIONS = "--import ./tests/automatic-fixture.ts";
  await studio.restart();
  await begin(page, studio);
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("First cut mode").selectOption("automatic");
}

test("trimming a reviewed draft retains its reference warning through explicit approval", async ({
  page,
  studio,
}, info) => {
  await begin(page, studio);
  const { generator } = studio;
  await mockDraft(generator);
  const final = await h3Clip(info.outputPath("final.mp4"), "1024x576", "green");
  for (const slot of [5, 6]) generator.outputOverrides.set(slot, final);
  generator.faults.unavailableQueue = true;
  studio.inspect = (q) => (q.includes("pocket watch") ? visible : lid);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("First cut mode").selectOption("review");
  await page.getByLabel("Review references, picture and sound").check();
  await button("Render draft for approval").click();
  await button("Review cut").click({ timeout: 60000 });
  const draft = page.getByLabel("Draft player");
  await expect(draft).toBeVisible({ timeout: 60000 });
  const src = await draft.getAttribute("src");
  await page.getByLabel("Trim end (frames)").fill("1");
  await button("Apply trims").click();
  await expect(draft).not.toHaveAttribute("src", src ?? "", { timeout: 30000 });
  await expect(draft).toBeVisible();
  await expect(page.getByLabel("Delivery result")).toContainText(
    "Reference review · Fail",
  );
  expect(generator.submissions).toHaveLength(4);
  await button("Render final").click();
  const player = page.getByLabel("Film player");
  await expect(player).toBeVisible({ timeout: 60000 });
  const result = player.locator("..").getByLabel("Delivery result");
  await expect(result).toContainText("Reference review · Fail");
  await expect(result).toContainText("Picture · Inconclusive", {
    timeout: 60000,
  });
  expect(generator.submissions).toHaveLength(6);
});

test("a malformed later answer cannot erase an observed early reveal", async ({
  page,
  studio,
}) => {
  await begin(page, studio);
  await mockDraft(studio.generator);
  studio.generator.faults.unavailableQueue = true;
  studio.inspect = (q) =>
    q.includes("pocket watch") ? visible : { answer: "yes", observation: "" };
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("Review references, picture and sound").check();
  await page.getByRole("button", { name: "Render draft" }).click();
  await page
    .getByRole("button", { name: "Review cut" })
    .click({ timeout: 60000 });
  await expect(page.getByLabel("Draft player")).toBeVisible({ timeout: 60000 });
  const result = page.getByLabel("Delivery result");
  await expect(result).toContainText("Reference review · Fail");
  await expect(result).toContainText("A silver watch lies beside the box.");
  await expect(result).toContainText(
    "inconclusive · Expected a closed red lid",
  );
  expect(studio.generator.submissions).toHaveLength(4);
});

test("a restart during prompt writing reuses the completed reference review", async ({
  page,
  studio,
}) => {
  await begin(page, studio);
  await mockDraft(studio.generator);
  studio.generator.faults.unavailableQueue = true;
  let inspections = 0;
  let writing = false;
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  studio.reply = async (request) => {
    if (request.stage === "expand" && !writing) {
      writing = true;
      await hold;
    }
    return watch(request);
  };
  studio.inspect = (q) => {
    inspections++;
    return q.includes("pocket watch") ? visible : lid;
  };
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByLabel("Review references, picture and sound").check();
  await page.getByRole("button", { name: "Render draft" }).click();
  let completed = 0;
  try {
    await expect.poll(() => writing, { timeout: 60000 }).toBe(true);
    completed = inspections;
    expect(completed).toBeGreaterThan(0);
    studio.inspect = () => {
      inspections++;
      return hidden;
    };
    await studio.restart();
  } finally {
    release();
  }
  await page.getByRole("button", { name: "Review & export" }).click();
  await expect(page.getByLabel("Draft player")).toBeVisible({ timeout: 60000 });
  expect(inspections).toBe(completed);
  await expect(page.getByLabel("Delivery result")).toContainText(
    "Reference review · Fail",
  );
  expect(studio.generator.submissions).toHaveLength(4);
});

for (const uncertain of [false, true]) {
  test(`draft review keeps the original reference and records a ${uncertain ? "possible" : "confirmed"} early reveal`, async ({
    page,
    studio,
  }) => {
    await begin(page, studio);
    await mockDraft(studio.generator);
    studio.generator.faults.unavailableQueue = true;
    studio.inspect = (q) =>
      q.includes("pocket watch")
        ? uncertain
          ? { answer: "unknown", observation: "The contents are unclear." }
          : visible
        : lid;
    await page.getByRole("radio", { name: "Make a first cut" }).check();
    await page.getByLabel("First cut mode").selectOption("review");
    await page.getByLabel("Review references, picture and sound").check();
    await page
      .getByRole("button", { name: "Render draft for approval" })
      .click();
    const job = page.getByLabel("Film job", { exact: true });
    await expect(job).toContainText("Ready for review", { timeout: 60000 });
    await expect(job).toContainText(
      uncertain ? "Reference review · Inconclusive" : "Reference review · Fail",
    );
    await expect(job).toContainText("Completed with warnings");
    await expect(job).toContainText("pocket watch");
    await page.getByRole("button", { name: "Review & export" }).click();
    await expect(
      page.getByRole("button", { name: "Render final" }),
    ).toBeEnabled();
    await expect(page.getByLabel("Draft player")).toBeVisible();
    await expect(page.getByLabel("Film player")).toHaveCount(0);
    expect(studio.generator.submissions).toHaveLength(4);
  });
}

test("ordinary words for tools and markings do not trigger discovery screening", async ({
  page,
  studio,
}) => {
  let inspections = 0;
  studio.inspect = () => {
    inspections++;
    return hidden;
  };
  studio.reply = (req) =>
    req.stage === "outline" ? { facts: "Workroom", beats } : plan(req);
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page
    .getByLabel("Scenario")
    .fill(
      "A carpenter uses a saw to cut wood. A hidden camera films his shirt with red spots.",
    );
  await propose(page);
  await expect(page.getByRole("button", { name: "Use this plan" })).toBeVisible(
    { timeout: 30000 },
  );
  expect(inspections).toBe(0);
});

test("an explicitly empty background can be confirmed without excusing a missing feature", async ({
  page,
  studio,
}) => {
  await begin(page, studio);
  studio.reply = (req) =>
    req.stage === "outline"
      ? plan(req, [
          {
            ...outline[0],
            pictures: [{ ...box, details: "wooden counter, no objects" }],
          },
          outline[1],
        ])
      : watch(req);
  studio.inspect = (q) =>
    q.includes("pocket watch")
      ? hidden
      : { answer: "yes", observation: "Wooden counter, no objects visible." };
  await propose(page);
  await expect(page.getByRole("button", { name: "Use this plan" })).toBeVisible(
    { timeout: 30000 },
  );
});

test("a clear early reveal regenerates only the offending setting and binds the checked replacement", async ({
  page,
  studio,
}) => {
  await begin(page, studio);
  let seen = 0;
  const images: string[] = [];
  studio.inspect = (question, frames) => {
    images.push(...frames);
    return question.includes("pocket watch")
      ? ++seen <= 2
        ? visible
        : hidden
      : lid;
  };
  const bindings: string[] = [];
  studio.reply = (request) => {
    if (request.stage === "expand")
      bindings.push(
        ...request.beats.flatMap(
          (b) => b.references?.map((r) => r.imageId) ?? [],
        ),
      );
    return watch(request);
  };
  await propose(page);
  await expect(page.getByRole("button", { name: "Use this plan" })).toBeVisible(
    { timeout: 30000 },
  );
  expect(studio.generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
    expect.stringContaining("a closed red lid"),
    expect.stringContaining(rider.details),
    expect.stringContaining("a closed red lid"),
  ]);
  expect(bindings).toEqual(["ref3", "ref2"]);
  expect(seen).toBe(4);
  expect(images.every((bytes) => bytes.startsWith("iVBOR"))).toBe(true);
});

test("Automatic limits a repeated early reveal to one retry across a studio restart", async ({
  page,
  studio,
}) => {
  await beginAutomatic(page, studio);
  studio.inspect = (q) => (q.includes("pocket watch") ? visible : lid);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const job = page.getByLabel("Film job", { exact: true });
  for (const attempt of [1, 2]) {
    if (attempt === 2) {
      await studio.restart();
      await button("Create").click();
      await page.getByRole("radio", { name: "Make a first cut" }).check();
      await page.getByLabel("First cut mode").selectOption("automatic");
      studio.reply = (req) => (req.stage === "outline" ? {} : watch(req));
    }
    await button("Start automatic review and repair").click();
    await expect(job).toContainText(/Shot 1.*pocket watch.*retry limit/i, {
      timeout: 30000,
    });
    expect(studio.generator.submissions).toHaveLength(3);
    expect(studio.generator.submissions.every((g) => g["113"])).toBe(true);
  }
});

for (const [name, second] of [
  ["contradictory answers", visible],
  ["a negative label describing a visible watch", { ...visible, answer: "no" }],
  [
    "a positive label denying a visible watch",
    { answer: "yes", observation: "No watch is visible beside the lid." },
  ],
  [
    "limited resolution",
    {
      answer: "no",
      observation: "No watch is clearly discernible beneath it.",
    },
  ],
  ["a bare answer", { answer: "no", observation: "No." }],
] as const) {
  test(`keep the reference unresolved without spending a retry for ${name}`, async ({
    page,
    studio,
  }) => {
    await begin(page, studio);
    let n = 0;
    studio.inspect = (q) =>
      q.includes("pocket watch")
        ? name === "contradictory answers" && ++n === 1
          ? hidden
          : second
        : lid;
    await propose(page);
    await expect(
      page
        .getByRole("alert")
        .filter({ hasText: /visibility uncertain.*pocket watch/ }),
    ).toBeVisible({ timeout: 30000 });
    expect(studio.generator.submissions).toHaveLength(2);
  });
}

test("a paused Automatic review rechecks the same still after restart and preserves the retry budget", async ({
  page,
  studio,
}) => {
  await beginAutomatic(page, studio);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const job = page.getByLabel("Film job", { exact: true });
  studio.inspect = () => ({
    answer: "unknown",
    observation: "The background is unclear.",
  });
  await button("Start automatic review and repair").click();
  await expect(job).toContainText(/Paused.*visibility uncertain/s, {
    timeout: 30000,
  });
  await studio.restart();
  await button("Render").click();
  await expect(job).toContainText(/visibility uncertain/);
  expect(studio.generator.submissions).toHaveLength(2);
  studio.inspect = (q) => (q.includes("pocket watch") ? visible : lid);
  await button("Resume film").click();
  await expect(job).toContainText(/retry limit/i, { timeout: 30000 });
  expect(studio.generator.submissions).toHaveLength(3);
});

test("missing visibility rules stop a discovery before preparing images", async ({
  page,
  studio,
}) => {
  await begin(page, studio);
  studio.reply = (req) =>
    req.stage === "staging"
      ? watch(req)
      : { facts: "A discovery", beats: outline };
  await propose(page);
  await expect(
    page.getByRole("alert").filter({ hasText: /identify the discovery/i }),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(0);
});

test("a conflicting imported setting blocks the proposal without replacing the filmmaker's image", async ({
  page,
  studio,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Open library").click();
  await page
    .getByLabel("Import reference")
    .setInputFiles("examples/cyclist/signal-box.jpg");
  await expect(page.getByLabel("Reference name")).toHaveValue("signal-box.jpg");
  await page.getByLabel("Reference name").fill(box.subject);
  await page.getByLabel("Reference category").selectOption("Location");
  await page.getByLabel("Persistent details").fill(box.details);
  await button("Close library").click();
  await begin(page, studio);
  studio.inspect = (q) => (q.includes("pocket watch") ? visible : lid);
  await propose(page);
  await expect(
    page.getByRole("alert").filter({ hasText: /Replace the assigned image/ }),
  ).toBeVisible({ timeout: 30000 });
  expect(studio.generator.submissions.map((g) => g["5"].inputs.text)).toEqual([
    expect.stringContaining(rider.details),
  ]);
});

test("a definite rejection lets a later retry submit the unspent replacement", async ({
  page,
  studio,
}) => {
  await begin(page, studio);
  const { generator } = studio;
  generator.faults.rejectSubmission = 3;
  let outlines = 0;
  studio.reply = (request) => {
    if (request.stage === "outline") outlines++;
    return watch(request);
  };
  let seen = 0;
  studio.inspect = (q) =>
    q.includes("pocket watch") ? (++seen <= 2 ? visible : hidden) : lid;
  await propose(page);
  await expect(
    page.getByRole("alert").filter({ hasText: /Generator rejected shot/ }),
  ).toBeVisible({ timeout: 30000 });
  await page.getByRole("button", { name: "Plan timed beats" }).click();
  await expect(page.getByRole("button", { name: "Use this plan" })).toBeVisible(
    { timeout: 30000 },
  );
  expect(outlines).toBe(1);
  expect(generator.submissions).toHaveLength(4);
  expect(seen).toBe(4);
});

test("Automatic recovery collects the submitted replacement once and screens it before writing prompts", async ({
  page,
  studio,
}) => {
  await beginAutomatic(page, studio);
  const { generator } = studio;
  generator.faults.holdHistory = 3;
  let seen = 0;
  studio.inspect = (q) =>
    q.includes("pocket watch") ? (++seen <= 2 ? visible : hidden) : lid;
  try {
    await page
      .getByRole("button", { name: "Start automatic review and repair" })
      .click();
    await expect
      .poll(() => generator.submissions.length, { timeout: 30000 })
      .toBe(3);
    studio.reply = (req) =>
      req.stage === "expand"
        ? { shots: [] }
        : req.stage === "outline"
          ? {}
          : watch(req);
    await studio.restart();
    await page.getByRole("button", { name: "Render", exact: true }).click();
  } finally {
    generator.release();
  }
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    /Writing prompts.*Return exactly/s,
    { timeout: 30000 },
  );
  expect(seen).toBe(4);
  expect(generator.submissions).toHaveLength(3);
});

test("an incompatible eyeline stops the cut even with literal action coverage and safe stills", async ({
  page,
  studio,
}) => {
  await begin(page, studio);
  studio.inspect = (q) => (q.includes("pocket watch") ? hidden : lid);
  const seen: string[] = [];
  studio.reply = (request) => {
    const reply = watch(request);
    if (reply.beats)
      reply.beats[0].visibility.view = "looks toward the box in front of her";
    if (request.stage === "verify") {
      seen.push(request.prompts?.[0].prompt ?? "");
      return {
        staging: reply.staging,
        issues: [
          {
            shot: 1,
            action: "faces the box in front of her",
            kind: "missing",
            reason: "The cyclist's gaze toward the box is missing",
            evidence: "looks toward the box in front of her",
          },
        ],
        visibility: [
          { shot: 1, eyeline: "issue", disclosure: "pass" },
          { shot: 2, eyeline: "pass", disclosure: "pass" },
        ],
      };
    }
    return reply;
  };
  await page.getByRole("radio", { name: "Make a first cut" }).check();
  await page.getByRole("button", { name: "Render draft" }).click();
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    /Shot 1 must show.*faces the box/,
    { timeout: 30000 },
  );
  expect(seen[0]).toContain("subject_definitions:");
  expect(seen).toHaveLength(2);
  expect(studio.generator.submissions).toHaveLength(2);
});

for (const premature of [false, true]) {
  test(
    premature
      ? "a disclosure in appended continuity blocks an otherwise acceptable clue"
      : "a distant sail is allowed before a distinct hull",
    async ({ page, studio }) => {
      const shots = [
        {
          ...beats[0],
          action: "spots a white sail",
          pictures: [
            {
              subject: "Horizon",
              role: "Setting",
              details: "white sail above fog",
            },
          ],
        },
        {
          ...beats[1],
          action: "sees the vessel",
          pictures: [
            {
              subject: "Vessel",
              role: "Setting",
              details: "ship on open water",
            },
          ],
        },
      ];
      const reviews: unknown[] = [];
      studio.reply = (req) => {
        const reply = plan(
          req,
          req.stage === "expand" && req.beats.length === 1
            ? [{ ...shots[0], action: req.beats[0].action }]
            : shots,
        );
        if (reply.beats) {
          reply.beats[0].visibility.mayShow = "white sail above fog";
          const [first, last] = reply.beats;
          const state = premature
            ? [
                {
                  subject: "Vessel",
                  attribute: "hull",
                  start: "visible above the waves",
                  change: "",
                  end: "",
                  reason: "",
                },
              ]
            : [];
          return { ...reply, beats: [{ ...first, state }, last] };
        }
        if (req.stage === "verify") {
          const first = req.prompts?.[0];
          reviews.push(first);
          if (first?.prompt?.includes("Vessel hull is visible above the waves"))
            return {
              staging: reply.staging,
              issues: [
                {
                  shot: 1,
                  action: "spots a white sail above fog",
                  kind: "contradiction",
                  reason: "The hull is revealed before the look",
                  evidence: "Vessel hull is visible above the waves",
                },
              ],
              visibility: [
                { shot: 1, eyeline: "pass", disclosure: "issue" },
                { shot: 2, eyeline: "pass", disclosure: "pass" },
              ],
            };
        }
        return reply;
      };
      const questions: string[] = [];
      studio.inspect = (q) => {
        questions.push(q);
        if (q.includes("distinct hull"))
          return {
            answer: "no",
            observation: "Only the triangular canvas is above the fog.",
          };
        return {
          answer: "yes",
          observation: q.includes("white sail")
            ? "White sail above mist."
            : "Ship in open water.",
        };
      };
      await page.getByRole("button", { name: "Plan from a brief" }).click();
      await page
        .getByLabel("Scenario")
        .fill("A captain spots a white sail above fog, then sees the vessel.");
      await propose(page);
      const result = premature
        ? page.getByRole("alert").filter({ hasText: /Shot 1 must show/ })
        : page.getByRole("button", { name: "Use this plan" });
      await expect(result).toBeVisible({ timeout: 30000 });
      expect(reviews[0]).toMatchObject({
        visibility: {
          mayShow: "white sail above fog",
          conceal: "distinct hull",
        },
      });
      expect(questions.some((q) => q.includes("distinct hull"))).toBe(true);
      expect(questions.some((q) => q.includes("white sail above fog"))).toBe(
        true,
      );
      expect(studio.generator.submissions).toHaveLength(2);
    },
  );
}
