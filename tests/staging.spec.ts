import { expect, type Page } from "@playwright/test";
import { test, plan, piratePlan, beats } from "./planning-fixture.ts";
const brief =
  "A captain at the wheel spots a sail, extends a telescope and sees another ship.";
async function propose(page: Page, scenario = brief) {
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByLabel("Scenario").fill(scenario);
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
}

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
        "raises the tool to the captain's eye and slides the sections apart";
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
