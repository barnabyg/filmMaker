import { test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { qualifyLongFilm } from "./long-films.ts";

for (const name of ["cyclist", "courier", "recovery", "mixed"] as const) {
  test(`qualify unattended ${name}`, async () => {
    test.setTimeout(30 * 60 * 60 * 1000);
    const parent = path.resolve(
      process.env.FILMMAKER_QUALIFICATION_DIR || "projects/long-films",
    );
    await mkdir(parent, { recursive: true });
    const dir = path.join(parent, `${Date.now()}-${name}`);
    console.log("Private study directory", dir);
    const result = await qualifyLongFilm(dir, name, "live");
    if ("reason" in result) {
      console.log(result.status, result.reason);
      if (result.status === "unsupported") test.skip(true, result.reason);
      throw Error(result.reason);
    }
    console.log("Watch both exports with sound and complete review.json");
  });
}
