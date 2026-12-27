import { execFileSync } from "node:child_process";

// Fixed, original diagrams. Each pair has an identical plan. Only the pixels
// change. The answer key stays outside the messages to the evaluator.
function shot(
  action: string,
  startState: string,
  endState = startState,
  continuity = "",
) {
  return { action, startState, endState, continuity };
}

const plans = {
  extension: [
    shot(
      "A brass telescope extends horizontally. Its left end stays fixed while nested tubes slide out to the right.",
      "Short telescope",
      "Telescope more than twice its original length",
    ),
  ],
  entrance: [
    shot(
      "The person crosses the doorway from the grassy outdoor area on the left into the room on the right.",
      "Person outside on the left",
      "Person inside on the right",
    ),
  ],
  prop: [
    shot(
      "The lamp on the desk switches on and stays bright.",
      "Lamp off",
      "Lamp glowing yellow",
    ),
  ],
  identity: [
    shot("A person faces the camera.", "Person in red hat and coat"),
    shot(
      "A person faces the camera.",
      "Person facing forward",
      "Person facing forward",
      "The same person, face, hat and coat must be preserved across the cut.",
    ),
  ],
  "intentional-cut": [
    shot("The house stands in daylight.", "Day"),
    shot(
      "The house stays in view.",
      "House in view",
      "House in view",
      "Intentional time jump from bright day to dark night at this cut. A daylight second shot would contradict the jump.",
    ),
  ],
};

export const visualControls = Object.entries(plans).flatMap(
  ([category, shots]) =>
    (["pass", "fail"] as const).map((expected) => ({
      id: `${category}-${expected}`,
      category,
      expected,
      event: shots.length === 2 ? ("join" as const) : ("shot" as const),
      shot: shots.length,
      shots,
    })),
);

type Control = (typeof visualControls)[number];
export const diagramFormat = {
  settings: { width: 512, height: 288, fps: 24 },
  duration: 2,
  posesPerSecond: 4,
};
const { width, height, fps } = diagramFormat.settings;
const posesPerShot = diagramFormat.duration * diagramFormat.posesPerSecond;
function draw(control: Control, n: number) {
  const pixels = Buffer.alloc(width * height * 3);
  function box(x: number, y: number, w: number, h: number, rgb: number) {
    const color = Buffer.from([rgb >> 16, rgb >> 8, rgb]);
    for (let row = y; row < y + h; row++) {
      const start = 3 * (width * row + x);
      pixels.fill(color, start, start + 3 * w);
    }
  }
  function disc(x: number, y: number, r: number, rgb: number) {
    for (let dy = -r; dy <= r; dy++) {
      const dx = Math.floor(Math.sqrt(r * r - dy * dy));
      box(x - dx, y + dy, 2 * dx + 1, 1, rgb);
    }
  }
  const correct = control.expected === "pass";
  const second = n >= posesPerShot;
  const ink = 0x172134;
  const night = second && correct && control.category === "intentional-cut";
  const progress = Math.min(1, Math.max(0, (n - 1) / (posesPerShot - 3)));
  box(0, 0, width, height, night ? 0x101938 : 0x99d6f9);
  box(0, 222, width, 66, night ? 0x183030 : 0x438062);
  function person(x: number, y: number, unit: number, other = false) {
    const coat = other ? 0x2946ac : 0xc52426;
    const face = other ? 0x83462a : 0xffcc90;
    for (const sign of [-1, 1])
      box(x + sign * unit - 6, y + 5 * unit, 12, 3 * unit, ink);
    box(x - 2 * unit, y + unit, 4 * unit, 5 * unit, coat);
    disc(x, y, 2 * unit, face);
    for (const sign of [-1, 1])
      disc(x + sign * unit, y, Math.ceil(unit / 5), ink);
    if (other) box(x - unit, y + unit, 2 * unit, Math.ceil(unit / 2), ink);
    box(x - 2 * unit, y - 3 * unit, 4 * unit, 2 * unit, coat);
    box(x - 3 * unit, y - unit, 6 * unit, Math.ceil(unit / 2), coat);
  }
  switch (control.category) {
    case "extension": {
      box(0, 0, width, height, ink);
      const reach = correct ? Math.round(progress * 248) : 0;
      box(60, 129, reach + 71, 30, 0xefa838);
      box(
        70 + Math.floor(reach / 2),
        120,
        65 + Math.ceil(reach / 2),
        48,
        0xc07821,
      );
      box(84 + reach, 111, 98, 66, 0xf9b738);
      box(84 + reach, 119, 98, 9, 0xffe095);
      box(43, 119, 22, 50, 0xffd470);
      box(169 + reach, 102, 16, 84, 0xffd470);
      box(185 + reach, 108, 7, 72, 0x79c4ec);
      break;
    }
    case "entrance":
      disc(72, 48, 29, 0xffde5d);
      box(260, 0, 252, 222, 0xe9c498);
      box(260, 222, 252, 66, 0x875032);
      box(242, 16, 26, 222, 0x543627);
      box(242, 16, 270, 28, 0x543627);
      box(415, 172, 84, 20, 0x643923);
      box(437, 192, 18, 40, 0x643923);
      person(
        95 + Math.round(270 * (correct ? progress : 1 - progress)),
        121,
        15,
      );
      break;
    case "identity":
      person(second ? 270 : 240, 96, 24, second && !correct);
      break;
    case "prop": {
      const lit = correct && n >= posesPerShot / 2;
      box(0, 0, width, height, ink);
      box(0, 226, width, 62, 0x976343);
      box(245, 118, 22, 102, 0x797980);
      box(193, 210, 126, 16, 0xc1c0bc);
      if (lit) disc(256, 115, 89, 0xdc8420);
      disc(256, 123, 32, lit ? 0xffffac : 0x505358);
      box(185, 58, 142, 63, lit ? 0xffea45 : 0x7b7f89);
      box(168, 108, 176, 20, lit ? 0xfff377 : 0x91959e);
      break;
    }
    case "intentional-cut":
      disc(78, 62, 34, night ? 0xf7f1ed : 0xffdc40);
      if (night) disc(93, 54, 29, 0x101938);
      box(166, 134, 180, 100, night ? 0x423b49 : 0xead3b2);
      for (let i = 0; i < 76; i++)
        box(256 - i, 60 + i, 2 * i + 1, 1, night ? 0x6c3438 : 0xc34423);
      box(188, 165, 44, 37, night ? 0xffdf7b : ink);
      box(270, 157, 41, 77, 0x643923);
      break;
  }
  return pixels;
}

// Four poses per second, encoded at the same rate and dimensions as an H3 draft.
export async function writeVisualControl(control: Control, file: string) {
  const poses = Array.from(
    { length: posesPerShot * control.shots.length },
    (_, n) => draw(control, n),
  );
  execFileSync(
    "ffmpeg",
    [
      "-nostdin",
      "-v",
      "error",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgb24",
      "-s",
      `${width}x${height}`,
      "-r",
      String(diagramFormat.posesPerSecond),
      "-i",
      "pipe:0",
      "-r",
      String(fps),
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      file,
    ],
    { input: Buffer.concat(poses), timeout: 15000, windowsHide: true },
  );
}
