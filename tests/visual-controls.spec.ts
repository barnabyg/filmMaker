import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import {
  visualControls,
  writeVisualControl,
} from "../qualification/visual-controls.ts";

test("the ten visual controls change the intended picture while keeping each paired plan blind", async () => {
  test.setTimeout(360000);
  const signatures = new Map<string, string[]>();
  for (const control of visualControls) {
    const file = test.info().outputPath(`${control.id}.mp4`);
    await writeVisualControl(control, file);
    const frames = execFileSync(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-i",
        file,
        "-vf",
        "scale=64:36",
        "-f",
        "framemd5",
        "-",
      ],
      { encoding: "utf8", timeout: 15000, windowsHide: true },
    )
      .trim()
      .split(/\r?\n/)
      .filter((line) => !line.startsWith("#"))
      .map((line) => line.split(",").at(-1)?.trim() ?? "");
    expect(frames).toHaveLength(48 * control.shots.length);
    expect(signatures.has(control.id)).toBe(false);
    signatures.set(control.id, frames);
  }
  for (const category of [
    "entrance",
    "extension",
    "prop",
    "identity",
    "intentional-cut",
  ]) {
    const cases = visualControls.filter((c) => c.category === category);
    expect(cases).toHaveLength(2);
    expect(cases[0].shots).toEqual(cases[1].shots);
    const right = signatures.get(`${category}-pass`);
    const wrong = signatures.get(`${category}-fail`);
    if (!right || !wrong) throw Error(`Missing control pair for ${category}`);
    expect(right.at(-1)).not.toBe(wrong.at(-1));
    if (cases[0].event === "join") expect(right[47]).toEqual(wrong[47]);
  }
});
