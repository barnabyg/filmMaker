import { expect, type Page } from "@playwright/test";
import { test, plan, piratePlan, beats } from "./planning-fixture.ts";
const brief =
  "A captain at the wheel spots a sail, extends a telescope and sees another ship.";
async function propose(page: Page, scenario = brief) {
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByLabel("Scenario").fill(scenario);
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
}

const telescope = {
  subject: "Telescope",
  attribute: "length",
  initial: "short",
  shots: [2, 3],
  changes: [{ shot: 2, end: "long" }],
};

test("the studio inherits the extended length only in the following use shot", async ({
  page,
  studio,
}) => {
  let reviewed: string[] = [];
  studio.reply = (req) => {
    const result = piratePlan(req);
    if (req.stage === "outline" && "beats" in result && result.beats)
      return {
        ...result,
        tracks: [
          telescope,
          {
            subject: "Captain",
            attribute: "costume",
            initial: "eyepatch over right eye",
            shots: [1, 2, 3],
            changes: [],
          },
        ],
        beats: result.beats.map(({ state: _state, ...beat }) => beat),
      };
    if (req.stage === "verify")
      reviewed = req.prompts?.map((p) => p.prompt ?? "") ?? [];
    return result;
  };
  await propose(page);
  await expect(page.getByLabel("Proposed changes")).toContainText("4 shots");
  expect(reviewed.map((text) => text.includes("Telescope length"))).toEqual([
    false,
    true,
    true,
    false,
  ]);
  expect(reviewed[1]).toContain("ends as long");
  expect(reviewed[2]).toContain("Telescope length is long.");
});

test("the studio rejects early changes and contradictory starts before generating references", async ({
  page,
  studio,
}) => {
  const problems: string[] = [];
  studio.reply = (req) => {
    const result = piratePlan(req);
    if (req.stage === "outline" && "beats" in result && result.beats) {
      if ("problem" in req) problems.push(String(req.problem));
      const track =
        "problem" in req
          ? {
              ...telescope,
              changes: [{ shot: 2, start: "medium", end: "long" }],
            }
          : {
              ...telescope,
              shots: [1, 2, 3],
              changes: [{ shot: 1, end: "long" }],
            };
      return {
        ...result,
        tracks: [track],
        beats: result.beats.map(({ state: _state, ...beat }) => beat),
      };
    }
    return result;
  };
  await propose(page);
  await expect(
    page.getByRole("alert").filter({ hasText: "Use only shot, end" }),
  ).toBeVisible();
  expect(problems).toHaveLength(1);
  expect(problems[0]).toContain("designated change");
  expect(studio.generator.submissions).toHaveLength(0);
});

for (const { name, tracks, error, kind } of [
  {
    name: "duplicate initial facts",
    tracks: [
      telescope,
      { ...telescope, subject: "TELESCOPE", initial: "long" },
    ],
    error: "single initial value",
  },
  {
    name: "an omitted preparation",
    tracks: [{ ...telescope, changes: [] }],
    error: "each missing change",
  },
  {
    name: "a tool missing during use",
    tracks: [{ ...telescope, shots: [2] }],
    error: "following use shot",
  },
  {
    name: "a tool missing after an equivalent change",
    kind: "change",
    tracks: [{ ...telescope, shots: [2] }],
    error: "following use shot",
  },
  {
    name: "a static preparation",
    tracks: [{ ...telescope, initial: "long" }],
    error: "already has that value",
  },
]) {
  test(`continuity tracks reject ${name} before any stills`, async ({
    page,
    studio,
  }) => {
    studio.reply = (req) => {
      const reply = piratePlan(req);
      if (kind && "moments" in reply && reply.moments)
        reply.moments[1].kind = kind;
      if ("beats" in reply && reply.beats)
        return {
          ...reply,
          tracks,
          beats: reply.beats.map(({ state: _state, ...beat }) => beat),
        };
      return reply;
    };
    await propose(page);
    await expect(
      page.getByRole("alert").filter({ hasText: error }),
    ).toBeVisible({ timeout: 12000 });
    expect(studio.generator.submissions).toHaveLength(0);
  });
}
test("a transfer is inherited across a cutaway and never repeated on return", async ({
  page,
  studio,
}) => {
  const actions = [
    "courier holds out the box",
    "recipient takes the box",
    "courier leaves",
    "recipient inspects the box",
  ];
  const sequence = actions.map((action) => ({
    ...beats[1],
    action,
    duration: 5,
  }));
  const tracks = [
    {
      subject: "box",
      attribute: "owner",
      initial: "courier",
      shots: [1, 2, 4],
      changes: [{ shot: 2, end: "recipient" }],
    },
  ];
  let proposed: string[] = [];
  studio.reply = (req) => {
    const reply = plan(req, sequence);
    if (reply.moments) reply.moments[1].kind = "change";
    if (reply.beats)
      return {
        ...reply,
        tracks,
        beats: reply.beats.map(({ state: _state, ...b }) => b),
      };
    if (req.stage === "verify")
      proposed = req.prompts?.map((p) => p.prompt ?? "") ?? [];
    return reply;
  };
  await propose(page, actions.join(". "));
  await expect(page.getByLabel("Proposed changes")).toContainText("4 shots");
  expect(proposed[0]).toContain("box owner is courier.");
  expect(proposed[1]).toContain(
    "box owner starts as courier, recipient takes the box, ends as recipient.",
  );
  expect(proposed[2]).not.toContain("box owner");
  expect(proposed[3]).toContain("box owner is recipient.");
});

test("a verifier restating an established state must clarify before rewriting a use shot", async ({
  page,
  studio,
}) => {
  let checks = 0,
    expansions = 0;
  studio.reply = (req) => {
    const reply = piratePlan(req);
    if (req.stage === "expand") expansions++;
    if (req.stage === "verify") {
      checks++;
      if (!("problem" in req))
        return {
          ...reply,
          issues: [
            { shot: 3, action: "looks through the already extended telescope" },
          ],
          coverage: [
            { shot: 3, evidence: "looks through the extended telescope" },
          ],
        };
    }
    return reply;
  };
  await propose(page);
  await expect(page.getByLabel("Proposed changes")).toContainText("4 shots", {
    timeout: 12000,
  });
  expect(checks).toBe(2);
  expect(expansions).toBe(2);
  expect(studio.generator.submissions).toHaveLength(2);
});

test("request a real citation for a paraphrase before rewriting a supported action", async ({
  page,
  studio,
}) => {
  let checks = 0,
    expansions = 0;
  studio.reply = (req) => {
    const reply = piratePlan(req);
    if (req.stage === "expand" && "shots" in reply && reply.shots) {
      expansions++;
      if (reply.shots.length === 3)
        reply.shots[2].prompt.description =
          "<Subject 1> peers through the long brass tube.";
    }
    if (req.stage === "verify") {
      checks++;
      return {
        ...reply,
        coverage: [
          {
            shot: 3,
            evidence:
              "problem" in req
                ? "peers through the long brass tube"
                : "raises the scope",
          },
        ],
      };
    }
    return reply;
  };
  await propose(page);
  await expect(page.getByLabel("Proposed changes")).toContainText("4 shots", {
    timeout: 12000,
  });
  expect(checks).toBe(2);
  expect(expansions).toBe(2);
});

test("repair a repeated change once and recheck the use against the original requirement", async ({
  page,
  studio,
}) => {
  const checked: string[] = [];
  const rewrites: unknown[] = [];
  studio.reply = (req) => {
    const result = piratePlan(req);
    if (req.stage === "expand" && "shots" in result && result.shots) {
      if ("correction" in req)
        rewrites.push({ count: req.beats.length, correction: req.correction });
      else if (result.shots.length === 3)
        result.shots[2].prompt.description =
          "<Subject 1> pulls the tube apart again and looks through the extended telescope.";
    }
    if (req.stage === "verify" && "staging" in result && result.staging) {
      checked.push(req.prompts?.[2].required ?? "");
      if (req.prompts?.[2].prompt?.includes("pulls the tube apart again")) {
        result.staging[2].status = "issue";
        return {
          ...result,
          issues: [
            {
              shot: 3,
              action: "start with the tool already extended at the eye",
              kind: "contradiction",
              evidence: "pulls the tube apart again",
              reason: "The tool changes length again during use.",
            },
          ],
        };
      }
    }
    return result;
  };
  await propose(page);
  await expect(page.getByLabel("Proposed changes")).toContainText("4 shots", {
    timeout: 12000,
  });
  expect(checked).toEqual([
    "looks through the extended telescope",
    "looks through the extended telescope",
  ]);
  expect(rewrites).toMatchObject([
    {
      count: 1,
      correction: {
        evidence: "pulls the tube apart again",
        reason: "The tool changes length again during use.",
      },
    },
  ]);
  expect(studio.generator.submissions).toHaveLength(2);
});

test("the verifier cannot treat a restated requirement as proof of omission", async ({
  page,
  studio,
}) => {
  const corrections: unknown[] = [];
  let checks = 0;
  studio.reply = (req) => {
    const reply = piratePlan(req);
    if ("correction" in req) corrections.push(req.correction);
    if (req.stage === "verify" && "staging" in reply && reply.staging) {
      checks++;
      reply.staging[2].status = "issue";
      return {
        ...reply,
        coverage: [
          { shot: 3, evidence: "looks through the extended telescope" },
        ],
        issues: [
          {
            shot: 3,
            kind: "missing",
            action: "bring the eyepiece to the eye",
            evidence: "looks through the extended telescope",
            reason: "looks through the extended telescope",
          },
        ],
      };
    }
    return reply;
  };
  await propose(page);
  await expect(
    page.getByRole("alert").filter({ hasText: /Shot 3: cite/ }),
  ).toBeVisible({ timeout: 12000 });
  expect(checks).toBe(2);
  expect(corrections).toHaveLength(0);
});

test("a fabricated contradiction cannot trigger a rewrite or clear the original evidence", async ({
  page,
  studio,
}) => {
  let expansions = 0;
  studio.reply = (req) => {
    const reply = piratePlan(req);
    if (req.stage === "expand") expansions++;
    if (req.stage === "verify" && "staging" in reply && reply.staging) {
      reply.staging[2].status = "issue";
      return {
        ...reply,
        issues: [
          {
            shot: 3,
            action: "looks through the extended telescope",
            kind: "contradiction",
            reason: "The use shot repeats the extension",
            evidence: "pulls the tube apart again",
          },
        ],
      };
    }
    return reply;
  };
  await propose(page);
  await expect(
    page.getByRole("alert").filter({ hasText: /Shot 3: cite/ }),
  ).toBeVisible({ timeout: 12000 });
  expect(expansions).toBe(2);
  expect(studio.generator.submissions).toHaveLength(2);
});

test("a staging issue needs its own evidence even when action coverage is missing", async ({
  page,
  studio,
}) => {
  let attempts = 0;
  studio.reply = (req) => {
    const reply = piratePlan(req);
    if (req.stage === "expand" && "shots" in reply && reply.shots) {
      attempts++;
      reply.shots[0].prompt.description = "<Subject 1> stands still.";
    }
    if (req.stage === "verify" && "staging" in reply && reply.staging)
      reply.staging[0].status = "issue";
    return reply;
  };
  await propose(page);
  await expect(
    page.getByRole("alert").filter({ hasText: /Shot 1: unresolved order/ }),
  ).toBeVisible({ timeout: 12000 });
  expect(attempts).toBe(2);
  expect(studio.generator.submissions).toHaveLength(2);
});

test("a missing change before eye contact is corrected within the workflow shot limits", async ({
  page,
  studio,
}) => {
  const requests: unknown[] = [];
  studio.reply = (req) => {
    const reply = piratePlan(req);
    if (req.stage === "staging" && "moments" in reply && reply.moments) {
      requests.push(req);
      if (requests.length === 1)
        return {
          moments: reply.moments
            .filter((m) => m.kind !== "prepare")
            .map((m) =>
              m.kind === "use"
                ? {
                    ...m,
                    kind: "action",
                    action: "raises the telescope to his eye",
                  }
                : m,
            ),
        };
    }
    return reply;
  };
  await propose(page);
  await expect(page.getByLabel("Proposed changes")).toContainText("4 shots", {
    timeout: 10000,
  });
  expect(requests[1]).toMatchObject({
    minimumShots: 2,
    maximumShots: 5,
    previous: { moments: expect.any(Array) },
    problem: expect.stringMatching(/change/i),
  });
  expect(studio.generator.submissions).toHaveLength(2);
});

test("extending an arm does not require extending an already prepared object", async ({
  page,
  studio,
}) => {
  studio.reply = (req) => {
    const actions = [
      "extends an arm",
      "looks through the already extended telescope",
      "sees a ship",
    ];
    const reply = plan(
      req,
      actions.map((action) => ({
        ...beats[0],
        pictures: [beats[0].pictures[0]],
        duration: 7,
        action,
      })),
    );
    if (reply.moments) reply.moments[1].kind = "use";
    return reply;
  };
  await propose(
    page,
    "A sailor extends an arm, looks through an already extended telescope and sees a ship.",
  );
  await expect(page.getByLabel("Proposed changes")).toContainText("3 shots", {
    timeout: 10000,
  });
});

for (const conflict of ["outline", "expand"]) {
  test(`a frontal shot with a forward clue behind the observer fails at ${conflict} even with positive checks`, async ({
    page,
    studio,
  }) => {
    studio.reply = (req) => {
      const result = plan(
        req,
        ["spots a light directly ahead", "discovers a lighthouse"].map(
          (action) => ({ ...beats[1], action }),
        ),
      );
      const frontal =
        "Close-up on face from front, horizon visible over his shoulder";
      if ("beats" in result && result.beats) {
        const v = result.beats[0].visibility;
        v.mustShow = "observer spots a light directly ahead";
        v.view =
          conflict === "outline"
            ? frontal
            : "wide profile with light directly ahead";
      }
      if (
        conflict === "expand" &&
        "shots" in result &&
        result.shots &&
        req.beats[0].shot === 1
      ) {
        result.shots[0].framing = frontal;
        result.shots[0].prompt.description =
          "<Subject 1> spots a light directly ahead. From the front a light is visible over his shoulder.";
      }
      return result;
    };
    await propose(
      page,
      "A walker spots a light directly ahead and discovers a lighthouse.",
    );
    await expect(
      page.getByRole("alert").filter({ hasText: /Shot 1:.*ahead/i }),
    ).toBeVisible({ timeout: 10000 });
    expect(studio.generator.submissions).toHaveLength(
      conflict === "outline" ? 0 : 1,
    );
  });
}
for (const stage of ["outline", "picture", "expand"]) {
  test(`premature discovery in ${stage} cannot be excused by a positive review`, async ({
    page,
    studio,
  }) => {
    const sequence = ["opens the lid", "discovers a ticking watch"].map(
      (action) => ({ ...beats[1], action }),
    );
    studio.reply = (req) => {
      const reply = plan(req, sequence);
      if (stage === "picture" && reply.beats)
        reply.beats[0].pictures = [
          { subject: "ticking watch", details: "bench", role: "Setting" },
        ];
      if (stage === "outline" && reply.beats)
        return {
          ...reply,
          tracks: [
            {
              subject: "box",
              attribute: "state",
              initial: "open lid, ticking watch visible inside",
              shots: [1],
              changes: [],
            },
          ],
          beats: reply.beats.map(({ state: _state, ...b }) => b),
        };
      if (stage === "expand" && reply.shots && req.beats[0].shot === 1)
        reply.shots[0].prompt.description +=
          " A ticking watch is visible inside.";
      return reply;
    };
    await propose(
      page,
      "The owner opens a container and finds a ticking watch.",
    );
    await expect(
      page.getByRole("alert").filter({
        hasText: /Shot 1: remove.*ticking watch.*before the reveal/,
      }),
    ).toBeVisible({ timeout: 12000 });
    expect(studio.generator.submissions).toHaveLength(
      stage === "expand" ? 1 : 0,
    );
  });
}
test("showing the discovery before its designated reveal must be fixed before stills", async ({
  page,
  studio,
}) => {
  let attempts = 0;
  studio.reply = (req) => {
    const result = plan(
      req,
      [
        "opens a container",
        "lifts out a small ticking watch",
        "holds the ticking watch up to the light",
      ].map((action) => ({ ...beats[1], duration: 7, action })),
    );
    if (req.stage === "staging") attempts++;
    return result;
  };
  await propose(page, "The owner opens a container and finds a ticking watch.");
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /Moment 2:.*ticking watch.*reveal/i }),
  ).toBeVisible({ timeout: 12000 });
  expect(attempts).toBe(2);
  expect(studio.generator.submissions).toHaveLength(0);
});
test("a combined use and reveal is split before committing to references", async ({
  page,
  studio,
}) => {
  let attempts = 0;
  studio.reply = (req) => {
    const reply = piratePlan(req);
    if (
      req.stage === "staging" &&
      !attempts++ &&
      "moments" in reply &&
      reply.moments
    )
      return { moments: reply.moments.filter((m) => m.kind !== "use") };
    return reply;
  };
  await propose(page);
  await expect(page.getByLabel("Proposed changes")).toContainText(
    /4 shots · 20 s proposed.*Estimated source per pass 40.5 s/,
  );
  expect(attempts).toBe(2);
  expect(studio.generator.submissions).toHaveLength(2);
});
test("preparation cannot disguise early eye contact behind its label", async ({
  page,
  studio,
}) => {
  studio.reply = (req) => {
    const reply = piratePlan(req);
    if ("moments" in reply && reply.moments)
      reply.moments[1].action =
        "wears an eyepatch over right eye, raises the tool to the captain's eye and slides the sections apart";
    return reply;
  };
  await propose(page);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /Moment 2: complete the change below the face/ }),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(0);
});
test("a repeated change starting in the clue's continuity is blocked before stills", async ({
  page,
  studio,
}) => {
  let outlines = 0;
  studio.reply = (req) => {
    const result = piratePlan(req);
    if (req.stage === "outline" && "beats" in result && result.beats) {
      outlines++;
      const state = [
        {
          subject: "Telescope",
          attribute: "length",
          start: "short",
          change: "starts sliding",
          end: "half open",
        },
      ];
      const [first, next, ...rest] = result.beats;
      return {
        ...result,
        beats: [
          { ...first, state },
          {
            ...next,
            state: [
              { ...state[0], start: "", change: "slides further", end: "long" },
            ],
          },
          ...rest,
        ],
      };
    }
    return result;
  };
  await propose(page);
  await expect(
    page.getByRole("alert").filter({ hasText: /keep the whole preparation/ }),
  ).toBeVisible();
  expect(outlines).toBe(2);
  expect(studio.generator.submissions).toHaveLength(0);
});
test("a positive visibility answer cannot override uncertain motion timing", async ({
  page,
  studio,
}) => {
  studio.reply = (req) => {
    const result = piratePlan(req);
    if ("staging" in result && result.staging)
      result.staging[1].status = "uncertain";
    return result;
  };
  await propose(page);
  await expect(
    page.getByRole("alert").filter({ hasText: /Shot 2: unresolved order/ }),
  ).toBeVisible();
  expect(studio.generator.submissions).toHaveLength(2);
});
test("a simple film needs only the two intervals required for twenty seconds", async ({
  page,
  studio,
}) => {
  const simple = ["walks down the platform", "sits on a bench"].map(
    (action, i) => ({ ...beats[i], action }),
  );
  studio.reply = (req) => plan(req, simple);
  await propose(page, "A traveller walks along the platform and sits down.");
  await expect(page.getByLabel("Proposed changes")).toContainText(
    /2 shots · 20 s proposed.*Estimated source per pass 20.25 s/,
  );
});
