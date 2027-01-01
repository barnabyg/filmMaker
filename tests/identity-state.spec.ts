import { identityProbes, identityFinding } from "../server/identity-review.ts";
import type { VisualCheck } from "../shared/visual-review.ts";
import { test, expect } from "@playwright/test";
import { checkContinuity, type Fact } from "../shared/continuity.ts";
import { blankShot } from "../shared/storyboard.ts";

function fact(
  subject: string,
  attribute: string,
  start = "",
  change = "",
  end = "",
  reason = "",
): Fact {
  return {
    subject,
    attribute,
    start,
    change,
    end,
    reason,
    identity: attribute.endsWith(" identity"),
  };
}
function shot(...facts: Fact[]) {
  return { ...blankShot(), state: { facts, applied: "" } };
}

test("costume constrains only the opening unless a result is specified", () => {
  const person = fact("Maya", "person identity", "brown eyes");
  const hat = fact("Maya", "Costume", "red hat");
  const removal = { ...hat, change: "removes the hat" };
  const states = checkContinuity([
    shot(person, hat),
    shot({ ...removal, start: "" }),
    shot(fact("Maya", "costume", "bareheaded")),
  ]);
  expect(states.map((s) => s.issue)).toEqual(["", "", ""]);
  expect(states[0].conditions[1].end).toBe("");
  expect(states[1].text).toContain(
    "costume starts as red hat, removes the hat.",
  );
  const frames = [0, 10, 20].map((frame) => ({ frame, jpeg: "image" }));
  const probes = identityProbes([states[0]], [frames]);
  expect(probes.find((p) => p.attribute === "costume")?.views).toEqual([
    frames[0],
  ]);
  expect(probes.find((p) => p.kind === "identity")?.views).toEqual(frames);
  const changed = shot(person, { ...removal, end: "bareheaded" });
  const next = checkContinuity([changed, shot(person)]);
  expect(next[0].text).toContain("ends as bareheaded");
  expect(next[1].text).toContain("costume starts as bareheaded");
  expect(checkContinuity([changed, shot(hat)])[1].issue).toContain(
    "bareheaded",
  );
});

test("a cutaway and handover keep one box, never a substitute or a second copy", () => {
  const box = "Red box";
  const appearance = "rectangular lacquer with a brass clasp";
  const start = shot(
    fact(box, "prop identity", appearance),
    fact(box, "owner", "Courier"),
    fact(box, "lid", "closed"),
  );
  const transfer = shot(
    fact(box, "owner", "", "watchmaker takes the box", "Watchmaker"),
  );
  const open = shot(fact(box, "lid", "", "raises the lid", "open"));
  const prefix = [start, transfer, shot(), open];
  const result = checkContinuity(prefix);
  expect(result.map((s) => s.issue)).toEqual(["", "", "", ""]);
  expect(result[2].text).toBe("");
  expect(result[3].text).toContain(appearance);
  expect(result[3].text).toContain("owner is Watchmaker");
  for (const error of [
    shot(fact(box, "prop identity", "round tin", "", "", "reverse angle")),
    shot(fact(box, "prop identity", "", "switch shape", "round tin")),
    shot(fact(box, "person identity", "a stranger")),
    shot(fact(box, "count", "two")),
    shot(fact(box, "owner", "Courier")),
    shot(
      fact(box, "prop identity"),
      fact("Other box", "prop identity", appearance),
    ),
  ])
    expect(checkContinuity([...prefix, error]).at(-1)?.issue).toBeTruthy();
});

test("compare the named subject over a cutaway and keep occlusion and disagreement unresolved", () => {
  const bicycle = fact(
    "Bicycle",
    "prop identity",
    "green frame with a silver rack",
  );
  const location = fact("Bicycle", "location", "outside the station");
  const lamp = fact("Lamp", "prop identity", "brass oil lamp");
  const changed = fact("Lamp", "power", "off", "lights the lamp", "on");
  const shots = [shot(bicycle, location), shot(lamp, changed), shot(bicycle)];
  const frames = shots.map((_, i) =>
    [0, 10, 20].map((n) => ({ frame: i * 24 + n, jpeg: "image" })),
  );
  const probes = identityProbes(checkContinuity(shots), frames);
  const again = probes.find(
    (p) => p.shot === 3 && p.attribute === "appearance",
  );
  if (!again) throw Error("No bicycle comparison");
  expect(again.views.map((f) => f.frame)).toEqual([10, 48, 58, 68]);
  expect(
    probes.find((p) => p.shot === 3 && p.attribute === "location")?.expected,
  ).toContain("outside");
  expect(
    probes.find((p) => p.shot === 2 && p.attribute === "power")?.expected,
  ).toMatch(/off.*on/);
  const yes: VisualCheck = {
    frame: 68,
    verdict: "pass",
    status: "consistent",
    observation: "Same green frame and silver rack from the opposite side.",
  };
  const no: VisualCheck = {
    frame: 68,
    verdict: "fail",
    status: "issue",
    observation: "Green frame and silver rack are unchanged.",
  };
  expect(identityFinding(again, yes, no).verdict).toBe("pass");
  expect(identityFinding(again, yes, yes).verdict).toBe("inconclusive");
  expect(identityFinding(again, yes).verdict).toBe("inconclusive");
  expect(
    identityFinding(again, { ...yes, observation: "The frame is cropped." }, no)
      .verdict,
  ).toBe("inconclusive");
  expect(
    identityFinding(
      again,
      { ...no, observation: "The bicycle is now a red scooter." },
      { ...yes, observation: "A red scooter replaces the bicycle." },
    ).verdict,
  ).toBe("fail");
});

test("failure needs affirmative evidence, including for a premature reveal", () => {
  const conditions = [
    fact("Box", "prop identity", "red lacquer with brass clasp"),
  ];
  const state = { conditions, conceal: "pocket watch" };
  const probes = identityProbes([state], [[{ frame: 3, jpeg: "view" }]]);
  const appearance = probes.find((p) => p.attribute === "appearance");
  if (!appearance) throw Error("Missing box");
  const yes: VisualCheck = {
    frame: 3,
    verdict: "pass",
    status: "consistent",
    observation: "A pocket watch lies inside the box.",
  };
  const no: VisualCheck = {
    frame: 3,
    verdict: "fail",
    status: "issue",
    observation: "Only the closed lid is visible.",
  };
  for (const observation of [
    "First view shows a red box but no clasp visible.",
    "The finish is indeterminate.",
    "No evidence of brass clasp.",
    "The clasp cannot be verified.",
  ])
    expect(
      identityFinding(
        appearance,
        { ...no, observation },
        { ...yes, observation },
      ).verdict,
    ).toBe("inconclusive");
  const early = probes.find((p) => p.attribute === "concealment");
  if (!early) throw Error("Missing protected discovery");
  expect(identityFinding(early, yes, yes).verdict).toBe("fail");
  expect(identityFinding(early, yes, no).verdict).toBe("inconclusive");
  expect(identityFinding(early, no, no).verdict).toBe("pass");
  const conflict = { ...no, observation: yes.observation };
  expect(identityFinding(early, conflict, conflict).verdict).toBe(
    "inconclusive",
  );
});

test("old libraries retain free-form identity names and significant internal spaces", () => {
  const old = shot(
    {
      ...fact("Red box", "prop identity", "tin", "changes", "case"),
      identity: undefined,
    },
    { ...fact("Red  box", "prop identity", "parcel"), identity: undefined },
  );
  const [state] = checkContinuity([old]);
  expect(state.issue).toBe("");
  expect(state.entries).toHaveLength(2);
  expect(identityProbes([state], [[{ frame: 0, jpeg: "old" }]])).toEqual([]);
});

test("quantity labels cannot overrule an explicit count of the named object", () => {
  const [state] = checkContinuity([
    shot(fact("Red box", "prop identity", "brass trim")),
  ]);
  const quantity = identityProbes([state], [[{ frame: 0, jpeg: "view" }]]).find(
    (p) => p.attribute === "quantity",
  );
  if (!quantity) throw Error("Missing count check");
  const check = (observation: string, one: boolean) => {
    const yes: VisualCheck = {
      frame: 0,
      status: "consistent",
      verdict: "pass",
      observation,
    };
    const no: VisualCheck = {
      frame: 0,
      status: "issue",
      verdict: "fail",
      observation,
    };
    return identityFinding(quantity, one ? yes : no, one ? no : yes).verdict;
  };
  expect(check("Two identical boxes stand together.", true)).toBe(
    "inconclusive",
  );
  expect(check("A single red box sits on oak.", false)).toBe("inconclusive");
  expect(check("Two identical boxes stand together.", false)).toBe("fail");
  expect(
    check("One box, never shown with multiple copies together.", true),
  ).toBe("pass");
  expect(check("One box with two dark bands on its lid.", true)).toBe("pass");
});

test("a changing appearance is distinct from the stable person identity", () => {
  const shots = [
    shot(
      fact("Captain", "person identity", "freckles"),
      fact(
        "Captain",
        "appearance",
        "freckles",
        "puts on disguise",
        "false beard",
      ),
    ),
  ];
  const probes = identityProbes(checkContinuity(shots), [
    [{ frame: 0, jpeg: "view" }],
  ]);
  expect(probes.map((p) => p.kind)).toEqual(["identity", "property"]);
});
