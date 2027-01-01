import { submitFirstCut } from "../qualification/first-cut.ts";
import { expect, type Page } from "@playwright/test";
import { test, plan, beats, type Studio } from "./planning-fixture.ts";
import type { Cut } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";
import { h3Clip } from "./footage.ts";
import type { Storyboard } from "../shared/storyboard.ts";

const courier =
  "A courier offers a closed red box. A watchmaker takes it, opens it and finds a pocket watch.";
const exterior = "rectangular red lacquer with a brass clasp";
const shop = "oak counter against a cream wall";
const delivery = [
  "offers the closed red box",
  "the watchmaker takes the red box",
  "opens the red box",
  "finds a pocket watch",
].map((action, i) => ({
  ...beats[0],
  action,
  duration: 5,
  scene: "Shop",
  pictures: [
    ...(i < 3
      ? [
          {
            role: "Character",
            subject: i ? "Watchmaker" : "Courier",
            details: i ? "white beard" : "dark curls",
          },
        ]
      : []),
    {
      role: "Setting",
      subject: "Counter",
      details: [
        shop,
        "reverse view of a bare counter",
        "empty oak worktop",
        "pocket watch on velvet lining",
      ][i],
    },
  ],
}));
function track(
  subject: string,
  attribute: string,
  initial: string,
  shots = [1, 2, 3, 4],
  changes: { shot: number; end: string }[] = [],
) {
  return { subject, attribute, initial, shots, changes };
}
function deliveryPlan(studio: Studio, insert = false) {
  const tracks = [
    track("Courier", "person identity", "dark curls", [1]),
    track("Watchmaker", "person identity", "white beard", [2, 3]),
    track("Counter", "setting identity", shop),
    track("Red box", "prop identity", exterior),
    track("Red box", "lid", "closed", undefined, [{ shot: 3, end: "open" }]),
    track("Red box", "owner", "Courier", undefined, [
      { shot: 2, end: "Watchmaker" },
    ]),
    track("Red box", "lining", "velvet", [4]),
  ];
  studio.reply = (req) => {
    const result = plan(req, delivery);
    if (result.moments)
      return {
        moments: result.moments.map((m, i) => ({
          ...m,
          kind: ["action", "change", "change", "reveal"][i],
          view: ["person", "person", "detail", "scene"][i],
        })),
      };
    if (result.beats)
      return {
        ...result,
        tracks,
        beats: result.beats.map(({ state: _, ...b }, i) => {
          if (insert && (i === 1 || i === 2))
            b.pictures = b.pictures.map((p) =>
              p.role === "Setting"
                ? {
                    ...p,
                    subject: "Red box",
                    details:
                      i === 1
                        ? "box held by both hands"
                        : "lid being lifted open",
                  }
                : p,
            );
          return b;
        }),
      };
    return result;
  };
  studio.inspect = (q, images) =>
    images.length === 2
      ? {
          answer: q.includes("contradiction") ? "no" : "yes",
          observation: "The rectangular red box has a matching brass clasp.",
        }
      : q.includes("multiple copies")
        ? { answer: "no", observation: "Only one box is visible." }
        : q.includes("pocket watch") && !q.includes("velvet")
          ? { answer: "no", observation: "Only a closed case is visible." }
          : {
              answer: "yes",
              observation:
                "A single rectangular red box with a brass clasp rests on oak.",
            };
  return tracks;
}
async function propose(page: Page, scenario = courier) {
  await page.getByRole("button", { name: "Plan from a brief" }).click();
  await page.getByLabel("Scenario").fill(scenario);
  await page.getByText("Planning options", { exact: true }).click();
  await page.getByLabel("Create missing references with Wan").check();
  await page.getByRole("button", { name: "Plan timed beats" }).click();
}
test("a handover reuses the exterior across angles, with a separate revealed interior after restart", async ({
  page,
  studio,
}) => {
  test.setTimeout(180000);
  deliveryPlan(studio);
  await propose(page);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await expect(button("Use this plan")).toBeVisible({ timeout: 15000 });
  const prompts = studio.generator.submissions.map((g) =>
    String(g["5"].inputs.text),
  );
  expect(prompts).toHaveLength(4);
  expect(prompts[1]).toContain(exterior);
  expect(prompts[1]).toContain(shop);
  expect(prompts[1]).toContain("closed");
  expect(prompts.slice(0, 3).join(" ")).not.toMatch(/watch\b|velvet/i);
  expect(prompts[3]).toContain(exterior);
  expect(prompts[3]).toMatch(/velvet/);
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  await studio.restart();
  const id = new URL(page.url()).searchParams.get("project");
  const board: Storyboard = await (
    await page.request.get(
      `${new URL(page.url()).origin}/api/projects/${id}/storyboard`,
    )
  ).json();
  const settings = board.shots.map(
    (s) => s.inputs?.references?.find((r) => r.role === "Setting")?.imageId,
  );
  expect(settings[0]).toBeTruthy();
  expect(settings.slice(1, 3)).toEqual([settings[0], settings[0]]);
  expect(settings[3]).not.toEqual(settings[0]);
  expect(board.shots[2].prompt).toContain("owner is Watchmaker");
  expect(board.shots[2].prompt).toContain(exterior);
  expect(board.shots.map((s) => s.state?.conceal)).toEqual([
    "pocket watch",
    "pocket watch",
    "pocket watch",
    undefined,
  ]);
  expect(board.shots[3].prompt).toContain("lining is velvet");
});

test("a second copy visible in a still blocks the whole plan after one replacement", async ({
  page,
  studio,
}) => {
  deliveryPlan(studio);
  const inspect = studio.inspect;
  studio.inspect = (q, images) =>
    q.includes("multiple copies")
      ? {
          answer: "yes",
          observation: "Two identical red boxes stand side by side.",
        }
      : inspect(q, images);
  await propose(page);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /multiple copies.*retry limit/i }),
  ).toBeVisible({ timeout: 15000 });
  expect(studio.generator.submissions).toHaveLength(6);
});
test("a protected discovery in the stable description is stopped before generating a still", async ({
  page,
  studio,
}) => {
  const tracks = deliveryPlan(studio);
  const box = tracks.find((t) => t.attribute === "prop identity");
  if (box) box.initial += " enclosing a pocket watch";
  await propose(page);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /before the reveal|hidden details/ }),
  ).toBeVisible({ timeout: 15000 });
  expect(studio.generator.submissions).toHaveLength(0);
});

test("a different box at the reveal cannot be approved by independent still checks", async ({
  page,
  studio,
}) => {
  deliveryPlan(studio);
  const original = studio.inspect;
  studio.inspect = (q, views) =>
    views.length === 2
      ? {
          answer: q.includes("contradiction") ? "yes" : "no",
          observation: "A round tin replaces the rectangular case.",
        }
      : original(q, views);
  await propose(page);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: /Red box.*identity|identity.*Red box/i }),
  ).toBeVisible({ timeout: 12000 });
  await expect(page.getByRole("button", { name: "Use this plan" })).toHaveCount(
    0,
  );
});

test("the selected box, owner and opening state survive a selective repair and final render", async ({
  page,
  studio,
}, info) => {
  test.setTimeout(600000);
  deliveryPlan(studio);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  Object.assign(studio.environment, {
    FILMMAKER_VISION_MODEL: "",
    NODE_OPTIONS: "--import ./tests/repair-fixture.ts",
    REVIEWS: JSON.stringify([
      {
        status: "performance",
        shot: 2,
        reason: "Missed transfer",
        alternatives: [],
      },
      { status: "pass", reason: "Transfer repaired." },
    ]),
  });
  const { generator } = studio;
  const draft = await h3Clip(info.outputPath("draft.mp4"), "512x288", "red");
  const final = await h3Clip(info.outputPath("final.mp4"), "1024x576", "blue");
  for (let i = 5; i <= 13; i++)
    generator.outputOverrides.set(i, i < 10 ? draft : final);
  await button("Create").click();
  await page.getByLabel("Scenario").fill(courier);
  await submitFirstCut(page);
  await expect(page.getByLabel("Film job", { exact: true })).toContainText(
    "Film complete",
    { timeout: 90000 },
  );
  await studio.restart();
  await button("Review & export").click();
  await expect(page.getByLabel("Draft player")).toBeVisible({ timeout: 15000 });
  await button("Check and repair").click();
  await expect(page.getByLabel("Cut repairs")).toContainText(
    "Transfer repaired.",
    { timeout: 90000 },
  );
  expect(generator.submissions).toHaveLength(9);
  await button("Render final").click();
  await button("Review cut").click({ timeout: 120000 });
  await expect(page.getByLabel("Film player")).toBeVisible({ timeout: 120000 });
  const url = new URL(page.url());
  const endpoint = `${url.origin}/api/projects/${url.searchParams.get("project")}`;
  const takes: Take[] = await (
    await page.request.get(`${endpoint}/takes`)
  ).json();
  const cuts = await (await page.request.get(`${endpoint}/films`)).json();
  const approved: Cut = cuts.current;
  expect(approved.approvedDraftId).toBeTruthy();
  expect(generator.submissions).toHaveLength(13);
  const boxes = new Set<string>();
  for (const [i, shot] of approved.board.shots.entries()) {
    const same = takes.filter((t) => t.shotId === shot.id);
    expect(same).toHaveLength(i === 1 ? 3 : 2);
    for (const take of same) {
      const binding = take.references?.find((r) => r.role === "Setting");
      expect(binding?.image.id).toBe(
        shot.inputs?.references?.find((r) => r.role === "Setting")?.imageId,
      );
      if (i < 3) boxes.add(binding?.image.id ?? "");
      expect(take.prompt).toContain(exterior);
      if (i === 1) expect(take.prompt).toContain("ends as Watchmaker");
      if (i === 2) expect(take.prompt).toContain("lid starts as closed");
      if (i < 3) expect(take.prompt).not.toMatch(/pocket watch|velvet/i);
    }
  }
  expect(boxes.size).toBe(1);
});

test("a prop insert cannot replace the established scene with future motion in the still", async ({
  page,
  studio,
}) => {
  const tracks = deliveryPlan(studio, true);
  tracks.splice(
    tracks.findIndex((t) => t.attribute === "setting identity"),
    1,
  );
  await propose(page);
  await expect(page.getByRole("button", { name: "Use this plan" })).toBeVisible(
    { timeout: 20000 },
  );
  const prompts = studio.generator.submissions.map((g) =>
    String(g["5"].inputs.text),
  );
  expect(prompts).toHaveLength(4);
  expect(prompts.join(" ")).not.toMatch(/both hands|being lifted/);
  expect(prompts[1]).toContain(shop);
});

for (const captain of [false, true]) {
  test(
    captain
      ? "the captain keeps one telescope from extension to use"
      : "the parked bicycle stays outside when the lamp is switched on",
    async ({ page, studio }) => {
      test.setTimeout(180000);
      const appearance = captain
        ? "brass tube with two dark bands"
        : "green frame with silver rack";
      const actions = captain
        ? [
            "spots a sail from the wheel",
            "extends a brass telescope below his face",
            "looks through the extended telescope",
            "sees another ship",
          ]
        : [
            "parks the bicycle outside",
            "switches the desk lamp on",
            "reads beside the lamp",
            "returns to the parked bicycle",
          ];
      const outline = actions.map((action, i) => ({
        ...beats[0],
        action,
        duration: 5,
        pictures: [
          {
            role: "Setting",
            subject: "View",
            details: captain
              ? i === 3
                ? "Ship on the horizon"
                : i === 0
                  ? "distant white sail above fog"
                  : "wooden deck"
              : i === 0 || i === 3
                ? "stone wall"
                : "wooden desk",
          },
        ],
      }));
      const tracks = captain
        ? [
            track("View", "setting identity", "wooden deck", [1, 2, 3]),
            track("Telescope", "prop identity", appearance, [2, 3]),
            track(
              "Telescope",
              "length",
              "compact",
              [2, 3],
              [{ shot: 2, end: "extended" }],
            ),
          ]
        : [
            track("Bicycle", "prop identity", appearance, [1, 4]),
            track(
              "Bicycle",
              "location",
              "near gate",
              [1, 4],
              [{ shot: 1, end: "parked outside" }],
            ),
            track(
              "Lamp",
              "prop identity",
              "brass lamp with green shade",
              [2, 3],
            ),
            track("Lamp", "power", "off", [2, 3], [{ shot: 2, end: "on" }]),
          ];
      studio.reply = (req) => {
        const result = plan(req, outline);
        if (result.moments)
          return {
            moments: result.moments.map((m, i) => ({
              ...m,
              kind: (captain
                ? ["action", "prepare", "use", "reveal"]
                : ["change", "change", "action", "action"])[i],
              view: (captain
                ? ["person", "detail", "person", "scene"]
                : ["scene", "detail", "scene", "scene"])[i],
            })),
          };
        if (result.beats)
          return {
            ...result,
            tracks,
            beats: result.beats.map(({ state: _, ...b }) => b),
          };
        return result;
      };
      studio.inspect = (q) => ({
        answer: /distinct hull|multiple copies|contradiction/.test(q)
          ? "no"
          : "yes",
        observation: "Only one matching subject occupies the foreground.",
      });
      await propose(
        page,
        captain
          ? "A captain at the wheel spots a sail, extends a telescope and sees another ship."
          : "A cyclist parks a bicycle outside, switches on a lamp inside, reads, and returns to the bicycle.",
      );
      await expect(
        page.getByRole("button", { name: "Use this plan" }),
      ).toBeVisible({ timeout: 20000 });
      const prompts = studio.generator.submissions.map((g) =>
        String(g["5"].inputs.text),
      );
      expect(prompts).toHaveLength(4);
      expect(prompts.filter((p) => p.includes(appearance))).toHaveLength(2);
      if (captain) {
        expect(prompts[0]).toContain("distant white sail above fog");
        expect(prompts[0]).toContain("wooden deck");
        expect(prompts[1]).not.toContain("sail");
        expect(prompts[1]).toContain("compact");
        expect(prompts[2]).toContain("extended");
        expect(prompts.slice(0, 3).join(" ")).not.toContain(
          "Ship on the horizon",
        );
      } else {
        expect(prompts[1]).toContain("power off");
        expect(prompts[2]).toContain("power on");
        expect(prompts.slice(1, 3).join(" ")).not.toContain("Bicycle");
        expect(prompts[3]).toContain("parked outside");
      }
    },
  );
}

test("a cutaway before the first tracked subject still guards the discovery", async ({
  page,
  studio,
}) => {
  deliveryPlan(studio);
  const outline = delivery.map((b, i) => ({
    ...b,
    action: [
      "scans the room",
      "approaches the counter",
      "turns to the worktop",
      "finds a pocket watch",
    ][i],
  }));
  studio.reply = (req) => {
    const result = plan(req, outline);
    if (result.beats)
      return {
        ...result,
        tracks: [track("Pocket watch", "prop identity", "silver case", [4])],
        beats: result.beats.map(({ state: _, ...b }) => b),
      };
    return result;
  };
  const response = page.waitForResponse((r) => r.url().endsWith("/plan"));
  await propose(
    page,
    "A watchmaker scans the room, approaches the counter and finds a pocket watch.",
  );
  const proposal = (await (await response).json()) as Storyboard;
  expect(proposal.shots?.map((s) => s.state?.conceal)).toEqual([
    "pocket watch",
    "pocket watch",
    "pocket watch",
    undefined,
  ]);
});

test("a locked first appearance anchors the comparison when replanning the reveal", async ({
  page,
  studio,
}) => {
  test.setTimeout(180000);
  deliveryPlan(studio);
  const initial = page.waitForResponse((r) => r.url().endsWith("/plan"));
  await propose(page);
  const { shots } = (await (await initial).json()) as Storyboard;
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Use this plan").click();
  await expect(page.getByLabel("Storyboard status")).toContainText(
    "Saved revision 1",
  );
  const url = new URL(page.url());
  const api = `${url.origin}/api/projects/${url.searchParams.get("project")}/storyboard`;
  const board: Storyboard = await (await page.request.get(api)).json();
  for (const shot of board.shots.slice(0, 3)) shot.locked = true;
  expect((await page.request.post(api, { data: board })).ok()).toBeTruthy();
  await studio.restart();
  const reply = studio.reply;
  studio.reply = (req) => {
    if (req.stage !== "outline") return reply(req);
    const result = plan(req, delivery);
    return {
      ...result,
      beats: result.beats?.map((b, i) => ({
        ...b,
        state: shots[i].state?.facts,
      })),
    };
  };
  const inspect = studio.inspect;
  studio.inspect = (q, images) =>
    images.length !== 2
      ? inspect(q, images)
      : {
          answer: q.includes("contradiction") ? "yes" : "no",
          observation: "A round tin replaces the rectangular box.",
        };
  await button("Create").click({ timeout: 15000 });
  await page.getByText("Planning options", { exact: true }).click();
  await page
    .getByLabel("Create missing references with Wan")
    .check({ timeout: 15000 });
  await button("Plan timed beats").click({ timeout: 15000 });
  await expect(
    page.getByRole("alert").filter({ hasText: /Red box identity differs/i }),
  ).toBeVisible({ timeout: 20000 });
  expect(studio.generator.submissions).toHaveLength(4);
});
