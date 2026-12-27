import { corroborate, aspect } from "../qualification/motion-pair.ts";
import { test, expect } from "@playwright/test";
import { protocol, instrument } from "../qualification/motion-controls.ts";
import { landmarks, measureMotion } from "../qualification/relative-motion.ts";
import {
  combine,
  reconcile,
  eventOrder,
  replay,
} from "../qualification/motion-decision.ts";
import type { Evidence } from "../qualification/temporal.ts";

const cases = protocol("development");
const tracks = cases[0].views.map((v) => landmarks(instrument(v)));
function sample(
  question: Evidence["question"],
  frame: number,
  value: boolean | null,
  observation: string,
  comparedTo?: number | "portrait",
  middle?: number,
): Evidence {
  return {
    question,
    frame,
    seconds: frame / 24,
    value,
    answer: value === null ? "unknown" : value ? "yes" : "no",
    observation,
    comparedTo,
    middle,
    referenceSha256: undefined,
    region: undefined,
    flag: undefined,
    unchanged: undefined,
  };
}
const triple = [
  sample("slide", 16, true, "Two sections slide apart.", 0, 8),
  sample("rigid", 16, false, "Joint spacing increases.", 0, 8),
  sample(
    "sections",
    16,
    true,
    "Brass telescope with two distinct rings.",
    0,
    8,
  ),
];

test("relative joint tracking discounts motion of the camera and the whole tool", () => {
  for (const { kind, views, expected } of cases)
    expect(
      measureMotion(views.map((v) => landmarks(instrument(v)))).verdict,
      kind,
    ).toBe(expected);
  const image = instrument(cases[0].views[1]);
  for (let y = 0; y < image.height; y++)
    image.rgb.fill(0, (y * image.width + 190) * 3, (y * image.width + 225) * 3);
  expect(landmarks(image)).toBeNull();
  expect(landmarks(instrument({ ...cases[0].views[0], x: 28 }))).toBeNull();
  expect(measureMotion([tracks[0], null, tracks[2]]).verdict).toBe(
    "inconclusive",
  );
  expect(
    measureMotion([
      tracks[0],
      landmarks(instrument({ ...cases[0].views[1], angle: 1.2 })),
      tracks[2],
    ]).verdict,
  ).toBe("inconclusive");
});

test("context alone cannot approve motion, nor can geometry resolve a contradiction", () => {
  expect(combine(triple, tracks).verdict).toBe("pass");
  expect(combine(triple.slice(0, 2), tracks).verdict).toBe("inconclusive");
  expect(combine(triple, [null, null, null]).verdict).toBe("inconclusive");
  expect(
    combine(
      [
        triple[0],
        sample("rigid", 16, true, "Rings stay fixed.", 0, 8),
        triple[2],
      ],
      tracks,
    ).verdict,
  ).toBe("inconclusive");
  expect(
    combine(
      triple,
      cases[4].views.map((v) => landmarks(instrument(v))),
    ).verdict,
  ).toBe("inconclusive");
});

test("two independent pixel measurements require a comparable instrument in every frame", () => {
  const views = protocol("development", true)[0].views.map(instrument);
  const marks = views.map(landmarks),
    sizes = views.map(aspect);
  const evidence = [3, 11, 20].map((n) =>
    sample("instrument", n, true, "One brass tube with two black bands."),
  );
  expect(corroborate(evidence, marks, sizes).verdict).toBe("pass");
  expect(corroborate(evidence, marks, [5, 5, 5]).verdict).toBe("inconclusive");
  expect(corroborate(evidence, marks, [null, 5, 7]).verdict).toBe(
    "inconclusive",
  );
  evidence[1].observation = "Two bands on a cropped brass tube.";
  expect(corroborate(evidence, marks, sizes).verdict).toBe("inconclusive");
});
test("order depends on a complete interval and an earlier clue", () => {
  expect(eventOrder(1, 4, 20, 27, 38)).toBe("pass");
  expect(eventOrder(1, 4, 20, 20, 38)).toBe("fail");
  expect(eventOrder(8, 4, 20, 27, 38)).toBe("fail");
  expect(eventOrder(1, 4, 20, 27, 11)).toBe("fail");
  const evidence = [
    sample("rigid", 16, true, "Fixed joints.", 4, 10),
    ...triple,
  ];
  const marks = new Map(tracks.map((m, i) => [8 * i, m]));
  const report = replay(
    [
      {
        action: "extends the brass telescope",
        view: "detail",
        startFrame: 0,
        endFrame: 22,
        motionStart: 3,
      },
    ],
    evidence,
    marks,
  );
  expect(report.changes[0]).toMatchObject({ eligible: false, verdict: "pass" });
  expect(report.events.extension.verdict).toBe("inconclusive");
  expect(report.order).toBe("inconclusive");
});

test("only visible separation can clarify an unsupported eye-contact answer", () => {
  const eye = sample(
    "looking",
    330,
    false,
    "Person holds telescope with eye near lens, but not directly against eye.",
  );
  const visible = sample(
    "separation",
    330,
    true,
    "A gap separates eyepiece and right eye.",
  );
  const cropped = sample(
    "separation",
    330,
    true,
    "Gap, but the eye is cropped above the telescope.",
  );
  expect(reconcile([eye, cropped]).observations[0].value).toBeNull();
  expect(reconcile([eye, visible]).observations[0].value).toBe(false);
  const contact = sample(
    "looking",
    330,
    true,
    "He looks through the telescope held at the eye.",
  );
  expect(reconcile([contact, visible]).observations[0].value).toBeNull();
  expect(contact.value).toBe(true);
});

test("unseen cuffs and disagreements stay unresolved, including several views of one frame", () => {
  const negative = sample(
    "sleeves",
    215,
    false,
    "First photo: no visible gloves or cuffs. Second photo: white cuffs.",
    "portrait",
  );
  const unseen = sample(
    "cuffs",
    215,
    null,
    "Cuffs hidden in portrait.",
    "portrait",
  );
  const match = sample("sleeves", 214, true, "Same dark sleeves.", "portrait");
  const observations = [negative, unseen, match, { ...match, frame: 213 }];
  expect(reconcile(observations).observations[0].value).toBeNull();
  const conflicting = sample(
    "sleeves",
    215,
    false,
    "Different sleeves, no visible cuffs.",
    "portrait",
  );
  expect(reconcile([conflicting, unseen]).observations[0].value).toBe(false);
  expect(
    replay(
      [{ action: "looks", startFrame: 120, endFrame: 216, view: "detail" }],
      observations,
      new Map(),
    ).events.continuity.verdict,
  ).toBe("inconclusive");
});
