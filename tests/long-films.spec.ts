import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { qualifyLongFilm } from "../qualification/long-films.ts";

test("long film qualification records unsupported briefs without planner or generator access", async () => {
  const info = test.info();
  for (const name of ["cyclist", "courier", "recovery", "mixed"] as const) {
    await qualifyLongFilm(info.outputPath(name), name, "probe");
    const report = JSON.parse(
      await readFile(info.outputPath(name, "result.json"), "utf8"),
    );
    expect(report).toMatchObject({
      status: "unsupported",
      reason: expect.stringMatching(/Automatic unavailable/i),
      videoRenders: 0,
      deliveredSeconds: 0,
    });
    if (name === "cyclist")
      expect(report.scenario).toContain(
        "40-second film. At dusk a cyclist parks",
      );
    if (name === "courier")
      expect(report.scenario).toContain(
        "60-second film. A courier tells a watchmaker “This is yours,”",
      );
  }
});
