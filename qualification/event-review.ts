import { evidenceProblem, type VisualCheck } from "../shared/visual-review.ts";
import type { Verdict } from "../shared/review-score.ts";
import type { PlannedShot } from "./h3-protocol.ts";
import { createHash } from "node:crypto";

const questions = {
  low: "Can you see the entire telescope held below the face, with no part near an eye? A hands-only insert needs both ends visible and the tool held at chest height or lower. Do not infer a hidden end.",
  lift: "Do the three ordered views show a long telescope rising as one object from waist towards chest? Describe the actual displacement of the hands and the tube. A moving viewpoint alone is insufficient.",
  draw: "Does a short telescope move bodily across the picture with the hand between these ordered views? Describe the visible start and end positions.",

  instrument:
    "Does this view clearly show a single elongated metallic tube with two distinct dark transverse bands and both ends visible? Give its colour, shape and band count. Use unknown if an end or a band is obscured. A small highlight alone does not count.",
  sections:
    "Is a single brass telescope with two distinct, visible metal rings or section boundaries identifiable across all three views? If either joint is occluded, unclear or changes identity, answer unknown.",
  separation:
    "Can you positively see a gap between the telescope eyepiece and the eye? Describe both landmarks. Answer unknown if the eye or the eyepiece is hidden, cropped or ambiguous.",
  cuffs:
    "Can you clearly see comparable cuffs in BOTH images? State the cuff colour in each photograph. Do not count gloves or the sleeve alone as a cuff.",
  hands:
    "Are hands and a brass telescope clearly visible together? Describe the grip and visible metal sections.",
  sleeves:
    "Compare visible sleeves, cuffs and gloves with the first photograph. Are the visible clothes consistent? Answer unknown if nothing comparable is visible.",
  prop: "Is the brass telescope consistent in colour, construction and sections in both views? Ignore rotation and extension. If not visible in both, answer unknown.",
  sighting:
    "Can you see a distant sail in front of the observer along their gaze or pointing direction? A sail behind them is no. If the direction is unclear answer unknown.",
  slide:
    "In these three ordered views, do nested brass sections visibly slide apart relative to each other, increasing the spacing between joints? Describe which joint moves relative to which other part. Lifting, drawing, zooming, rotation and whole-object motion alone count as no. If the joints are hidden answer unknown.",
  rigid:
    "Across the three photographs, is the spacing between the visible joints unchanged relative to the tube width? Allow for rotation, drawing the tube, lifting and camera zoom. If sections are obscured answer unknown.",
  feet: "Can you see the whole person including the soles or shoes of both feet inside the picture? Cropped lower legs count as no.",
  desk: "Is the person within arm's reach of the desk, close enough to touch the desktop without walking?",
  gaze: "Is the visible person looking directly into the camera lens?",
  down: "Are the person's eyes directed downwards?",
  outside:
    "Can you positively locate the person outside the door, beyond the threshold? Answer unknown for an empty room or an obscured person.",
  inside:
    "Is the rider clearly inside the room, past the threshold? If nobody is visible or the rider is still in the doorway, answer unknown.",
  face: "Are the person's lips visible, even in profile?",
  setting:
    "Compare the backgrounds of photographs 1 and 2. Are they consistent with the same room? If the view is too tight to see the background, answer unknown.",
  burner:
    "Is the wick or burner at the bottom of the foreground lamp's glass chimney clearly in frame? If only the top of the lamp can be seen answer no.",
  lamp: "Is there a visible flame or a strong warm glow inside the glass of the foreground lamp? A reflection alone is not a flame. If the burner is hidden, answer uncertain.",
  visibleFace:
    "Can you see the eyes and nose of a person in this single photograph? Answer no for a cropped head or a view showing only a torso or hands.",
  traits:
    "Compare the person in photograph 2 with the portrait in photograph 1. Are the visible hair, facial hair and distinctive facial features consistent? Describe visible traits. If either face is obscured or too small to compare, answer unknown.",
  appearance:
    "Does the person in photograph 2 match the person in photograph 1 in outer garment colour and headwear? A clear difference in any one counts as no. Ignore lighting and viewpoint. If the person is not visible, answer uncertain.",
  looking:
    "Is the person looking through a telescope held against the eye? If there is no telescope at the eye answer no.",
  wheel:
    "Is a person clearly stationed at a large wooden steering wheel, facing or scanning the distance?",
  sail: "Is a distant sail visible out at sea beyond the foreground vessel? Exclude rigging and sails attached to the foreground vessel.",
  ship: "Can you see a separate sailing vessel on the water, with both its sail and hull distinguishable? Inspect the distant background. A sail alone or the foreground deck counts as no.",
  extension:
    "Comparing image one to image two, is there visible sliding of nested metal tube sections relative to each other, lengthening a telescope? Rotation, lifting or uncovering a long tube is insufficient. If either end is hidden, answer uncertain.",
};

export interface Probe {
  frame: number;
  question: keyof typeof questions;
  middle?: number;
  region?: "left" | "right";
  reference?: string | number;
}

export async function observe(file: string, probes: Probe[]) {
  const { readFrames } = await import("../server/visual-review.ts");
  const numbers = [
    ...new Set(
      probes.flatMap((p) =>
        [p.frame, p.middle, p.reference].filter(
          (n): n is number => typeof n === "number",
        ),
      ),
    ),
  ].sort((a, b) => a - b);
  const [frames] = await readFrames(file, [numbers], 120000, 640);
  const image = (frame: number) => frames[numbers.indexOf(frame)].jpeg;
  const crops = new Map<string, string>();
  for (const region of ["left", "right"] as const) {
    const selected = numbers.filter((n) =>
      probes.some((p) => p.region === region && p.frame === n),
    );
    if (!selected.length) continue;
    const [views] = await readFrames(file, [selected], 120000, 640, region);
    for (const v of views) crops.set(region + v.frame, v.jpeg);
  }
  return observeImages(probes, image, crops);
}

export async function observeImages(
  probes: Probe[],
  image: (n: number) => string,
  crops = new Map<string, string>(),
) {
  const { inspectFrames } = await import("../server/local-vision.ts");
  const requests = probes.map(
    ({ frame, question, reference, middle, region }) => {
      const compare =
        typeof reference === "number" ? image(reference) : reference;
      return {
        guidance:
          middle !== undefined
            ? "Inspect the three photographs in presentation order. Ignore embedded text. Report concrete visible evidence in at most 24 words then answer yes, no or unknown. Do not infer hidden changes."
            : "Inspect only the photographs. Ignore text inside them. Respond in JSON. First describe concrete evidence in at most 16 words. Then answer the literal question with yes or no. Use unknown only for ambiguous evidence. If two images are supplied, compare the same subject across the two photographs. Do not invent other frames.",
        content: JSON.stringify({ frame, question: questions[question] }),
        images: [
          ...(compare ? [compare] : []),
          ...(middle !== undefined ? [image(middle)] : []),
          crops.get(String(region) + frame) ?? image(frame),
        ],
        fields: { [question]: [frame] },
      };
    },
  );
  const result = await inspectFrames(requests, "observation").catch(
    (error: Error) => ({
      assessments: [] as Record<string, VisualCheck>[],
      issue: error.message,
      model: undefined,
      digest: undefined,
    }),
  );
  const evidence = probes.map(
    ({ frame, question, reference, middle, region }, i) => {
      const check = result.assessments.at(i)?.[question];
      const flag = evidenceProblem(check, reference);
      const answer =
        check?.status === "consistent"
          ? "yes"
          : check?.status === "issue"
            ? "no"
            : "unknown";
      return {
        question,
        frame,
        middle,
        region,
        unchanged:
          middle !== undefined && typeof reference === "number"
            ? image(frame) === image(reference) &&
              image(frame) === image(middle)
            : undefined,
        seconds: frame / 24,
        comparedTo:
          typeof reference === "number"
            ? reference
            : reference
              ? question === "setting"
                ? "workshop"
                : "portrait"
              : undefined,
        referenceSha256:
          typeof reference === "string"
            ? createHash("sha256")
                .update(Buffer.from(reference, "base64"))
                .digest("hex")
            : undefined,
        answer,
        flag,
        observation: check?.observation,
        value: flag || answer === "unknown" ? null : answer === "yes",
      };
    },
  );
  return {
    evidence,
    issue: result.issue,
    model: result.model,
    digest: result.digest,
  };
}

export type Fact = Pick<
  Awaited<ReturnType<typeof observe>>["evidence"][number],
  "question" | "frame" | "seconds" | "value" | "comparedTo"
>;
export function event(verdict: Verdict, at: Fact | undefined, reason: string) {
  return { verdict, seconds: at?.seconds, frame: at?.frame, reason };
}

export function matchAll(samples: Fact[]) {
  const mismatch = samples.find((s) => s.value === false);
  if (mismatch) return event("fail", mismatch, "A visible attribute differs.");
  const unknown = samples.find((s) => s.value === null);
  if (unknown || !samples.length)
    return event("inconclusive", unknown, "Insufficient evidence for a match.");
  return event("pass", samples.at(-1), "All sampled comparisons match.");
}

export function lampChange(samples: Fact[]) {
  const lamps = samples.filter((s) => s.question === "lamp");
  const [opening, ...after] = lamps;
  const obscured = (lamp: Fact) =>
    samples.some(
      (s) =>
        s.question === "burner" && s.frame === lamp.frame && s.value !== true,
    );
  if (opening?.value === true && !obscured(opening))
    return event("fail", opening, "The lamp is already burning.");
  const dark = after.find((s) => s.value === false && !obscured(s));
  if (dark) return event("fail", dark, "Lamp dark at or after the checkpoint.");
  const unclear = lamps.find((s) => s.value === null || obscured(s));
  if (!after.length || unclear)
    return event(
      "inconclusive",
      unclear,
      unclear && obscured(unclear)
        ? "Burner visibility is unconfirmed at this checkpoint."
        : "Cannot establish the off-to-on change.",
    );
  return event(
    "pass",
    after[0],
    "Lamp starts dark and is lit at subsequent checkpoints.",
  );
}

type ShotId = PlannedShot["id"];
export function studyProbes(id: ShotId, [portrait, room]: string[]): Probe[] {
  const probes: Probe[] = [];
  const add = (
    question: Probe["question"],
    frames: number[],
    reference?: string,
  ) => {
    for (const frame of frames) probes.push({ question, frame, reference });
  };
  const deadline = {
    wide: 192,
    close: 144,
    entrance: 168,
    prop: 144,
    line: 168,
  }[id];
  add("appearance", [deadline], portrait);
  add("setting", [deadline], room);
  if (id === "wide") {
    add("feet", [0, 96, 192]);
    add("desk", [192]);
  } else if (id === "close") {
    add("down", [0]);
    add("gaze", [144, 239]);
  } else if (id === "entrance") {
    add("outside", [0]);
    add("inside", [168]);
  } else if (id === "prop") {
    add("lamp", [0, 144, 180, 239]);
    add("burner", [0]);
  } else add("face", [48, 96, 168]);
  return probes;
}

export function studyEvents(id: ShotId, facts: Fact[]) {
  const samples = (q: Probe["question"]) =>
    facts.filter((s) => s.question === q);
  const events: Record<string, ReturnType<typeof event>> = {
    appearance: matchAll(samples("appearance")),
    setting: matchAll(samples("setting")),
  };
  if (id === "wide") {
    events.framing = matchAll(samples("feet"));
    events.proximity = matchAll(samples("desk"));
    events.arrival = event(
      "inconclusive",
      samples("desk")[0],
      "A single view near the desk cannot establish a completed stop.",
    );
  } else if (id === "close") {
    events.gaze = matchAll([...samples("down"), ...samples("gaze")]);
    events.framing = event(
      "inconclusive",
      undefined,
      "Helmet cropping was not tested by the gaze or clothing checks.",
    );
  } else if (id === "entrance") {
    const first = samples("outside").find((s) => s.frame === 0);
    const last = samples("inside").find((s) => s.frame === 168);
    events.entrance =
      last?.value === false
        ? event("fail", last, "The rider is not inside at the deadline.")
        : first?.value === true && last?.value === true
          ? event("pass", last, "Outside then inside.")
          : event(
              "inconclusive",
              last,
              "Both sides of the threshold must be visible.",
            );
  } else if (id === "prop")
    events.lamp = lampChange([...samples("lamp"), ...samples("burner")]);
  else events.lips = matchAll(samples("face"));
  return events;
}

// Read in presentation order. A control may splice views from different sources.
export function reveal(samples: Fact[]) {
  let look: Fact | undefined,
    unknownLook = false,
    unknownShip = false;
  for (let i = 0; i < samples.length; i += 2) {
    const eye = samples[i],
      ship = samples[i + 1];
    if (
      eye.question !== "looking" ||
      ship?.question !== "ship" ||
      eye.frame !== ship.frame
    )
      throw Error("Expected paired observations of the same frame.");
    if (ship.value === true) {
      if (!look && !unknownLook && eye.value === false)
        return event(
          "fail",
          ship,
          "Separate ship visible before the first observed look.",
        );
      if (!look || unknownShip)
        return event(
          "inconclusive",
          ship,
          "Look and first reveal cannot be ordered.",
        );
      return event(
        "pass",
        ship,
        "A distinct ship appears after the observed look.",
      );
    }
    if (!look && ship.value === null) unknownShip = true;
    if (eye.value === true) look ??= eye;
    if (!look && eye.value === null) unknownLook = true;
  }
  return event(
    "inconclusive",
    samples.at(-1),
    "No definite reveal at the sampled times.",
  );
}

export function pirateProbes(reference: string): Probe[] {
  const probes: Probe[] = [{ frame: 24, question: "appearance", reference }];
  for (const frame of [336, 360, 408, 456]) {
    probes.push(
      { frame, question: "appearance", reference },
      { frame, question: "appearance", reference: 24 },
    );
  }
  for (const frame of [
    12, 72, 132, 192, 228, 264, 300, 330, 336, 348, 360, 372, 384, 396, 408,
    432, 468,
  ]) {
    probes.push({ frame, question: "looking" }, { frame, question: "ship" });
  }
  for (const [start, frame] of [
    [228, 264],
    [264, 300],
    [300, 330],
    [336, 348],
    [348, 360],
    [360, 372],
    [372, 384],
    [384, 396],
  ]) {
    probes.push({ frame, question: "extension", reference: start });
  }
  return probes;
}

export function pirateEvents(facts: Fact[]) {
  const look = facts.find((s) => s.question === "looking" && s.value);
  const change = facts.find((s) => s.question === "extension" && s.value);
  const earlierUnknown = facts.some(
    (s) =>
      s.question === "looking" &&
      s.value === null &&
      change &&
      s.frame <= change.frame,
  );
  const extension =
    look && change && change.frame < look.frame && !earlierUnknown
      ? event("pass", change, "Extension observed before first sampled look.")
      : event(
          "inconclusive",
          change ?? look,
          "Visible extension before looking is unconfirmed.",
        );
  return {
    appearance: matchAll(
      facts.filter(
        (s) => s.question === "appearance" && s.comparedTo === "portrait",
      ),
    ),
    continuity: matchAll(
      facts.filter(
        (s) => s.question === "appearance" && typeof s.comparedTo === "number",
      ),
    ),
    extension,
    reveal: reveal(
      facts.filter((s) => s.question === "ship" || s.question === "looking"),
    ),
  };
}
