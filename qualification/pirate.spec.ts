import { test } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { dedicatedGenerator } from "./local-studio.ts";
import { pirateDraft, pirateFinal } from "./pirate.ts";

test("qualify the pirate film with a separate draft approval", async () => {
  test.setTimeout(9 * 60 * 60 * 1000);
  const environment = await dedicatedGenerator();
  const resume = process.env.FILMMAKER_PIRATE_RUN;
  const retry = process.env.FILMMAKER_PIRATE_RETRY_DRAFT;
  if (retry && resume) throw Error("Choose only one pirate study action.");
  const parent = path.resolve(
    process.env.FILMMAKER_QUALIFICATION_DIR || "projects/pirate",
  );
  const existing = retry || resume;
  const dir = existing
    ? path.resolve(existing)
    : path.join(parent, String(Date.now()));
  console.log("Private study directory", dir);
  if (!existing) await mkdir(parent, { recursive: true });
  const pass = resume ? "final" : "draft";
  if (resume) await pirateFinal(dir, environment);
  else await pirateDraft(dir, environment, !!retry);
  console.log(
    "Review",
    `${pass}.mp4 with sound and complete`,
    `${pass}-review.json`,
  );
});
