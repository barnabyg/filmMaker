import type { observe, Fact } from "./event-review.ts";
import type { Result } from "./control-counts.ts";
import {
  screen,
  repeated,
  movement,
  beforeContact,
  orderedReveal,
  vessel,
} from "./temporal.ts";
export const sky = [156, 168, 180, 192, 354, 359, 384, 396];

export function temporalCases(
  observations: Awaited<ReturnType<typeof observe>>[],
) {
  const [original, reused, last] = observations.map((r) => {
    screen(r.evidence);
    return r.evidence;
  });
  const cases: (Result & { source: string; frames: number[] })[] = [];
  function add(
    category: string,
    source: string,
    frames: number[],
    expected: "pass" | "fail",
    actual: Result["actual"],
  ) {
    cases.push({ category, source, frames, expected, actual });
  }
  for (const [expected, frames] of [
    ["pass", [24, 48]],
    ["fail", [336, 345]],
  ] as const)
    add(
      "appearance",
      "A",
      [...frames],
      expected,
      repeated(
        original.filter(
          (f) =>
            f.question === "appearance" && frames.some((n) => n === f.frame),
        ),
        "Clothes",
      ).verdict,
    );
  for (const q of ["hands", "visibleFace"] as const)
    add(
      "framing",
      "C",
      [276, 300],
      q === "hands" ? "pass" : "fail",
      repeated(
        last.filter((e) => e.question === q),
        q,
      ).verdict,
    );
  const forward = movement(last.filter((e) => e.frame === 286));
  add("extension", "C", [270, 278, 286], "pass", forward.verdict);
  add(
    "extension",
    "C",
    [286, 278, 270],
    "fail",
    movement(last.filter((e) => e.frame === 270)).verdict,
  );
  add(
    "extension",
    "C",
    [288, 288, 288],
    "fail",
    movement(last.filter((e) => e.frame === 288)).verdict,
  );
  add("extension", "B", [396, 420, 441], "fail", movement(reused).verdict);
  function eye(frame: number): Fact {
    const seen = last.find(
      (f) => f.question === "looking" && f.frame === frame,
    );
    if (!seen) throw Error("Missing eye probe.");
    return seen;
  }
  for (const expected of ["pass", "fail"] as const) {
    const order =
      expected === "pass" ? [270, 278, 286, 354] : [354, 270, 278, 286];
    add(
      "contact",
      "C",
      order,
      expected,
      beforeContact(
        { ...forward, frame: order.indexOf(286) },
        { ...eye(354), frame: order.indexOf(354) },
        false,
      ).verdict,
    );
    const frames = expected === "pass" ? sky.slice(4) : sky;
    const views = frames.map((n) => ({
      eye: eye(n),
      ship: vessel(last.filter((f) => f.frame === n && f.question === "ship")),
    }));
    add("reveal", "C", frames, expected, orderedReveal(views).check.verdict);
  }

  return cases;
}
