import { test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { qualifyLongFilm } from "./long-films.ts";

test("deliver unattended direct finals in increasing runtime order", async () => {
  const selection = process.env.FILMMAKER_LONG_CASE || "Both";
  const quality = process.env.FILMMAKER_LONG_QUALITY || "low";
  if (quality !== "low" && quality !== "high")
    throw Error("Choose low or high resolution.");
  if (!["Both", "Cyclist", "Courier"].includes(selection))
    throw Error("Choose Both, Cyclist or Courier.");
  test.setTimeout((selection === "Both" ? 48 : 24) * 60 * 60 * 1000);
  const parent = path.resolve(
    process.env.FILMMAKER_QUALIFICATION_DIR || "projects/long-films",
  );
  await mkdir(parent, { recursive: true });
  for (const name of ["cyclist", "courier"] as const) {
    if (selection !== "Both" && selection.toLowerCase() !== name) continue;
    const dir = path.join(parent, `${Date.now()}-${name}`);
    console.log("Private study directory", dir, quality, "resolution");
    const result = await qualifyLongFilm(dir, name, "live", quality);
    if ("reason" in result) throw Error(result.reason);
    console.log(
      name,
      result.status,
      result.deliveredSeconds,
      "s",
      result.warnings,
    );
  }
});
