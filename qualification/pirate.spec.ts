import { test } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { dedicatedGenerator } from "./local-studio.ts";
import { pirateDraft, pirateFinal, repairPirate } from "./pirate.ts";

test("qualify the pirate film with a separate draft approval", async () => {
  test.setTimeout(12 * 60 * 60 * 1000);
  const startupError = process.env.FILMMAKER_PIRATE_REVIEW_ERROR;
  const environment = {
    ...(await dedicatedGenerator()),
    review:
      process.env.FILMMAKER_PIRATE_REVIEW !== "1"
        ? ("skip" as const)
        : startupError
          ? { unavailable: startupError }
          : undefined,
  };
  if (process.env.FILMMAKER_PIRATE_RUN)
    throw Error("Use -ApprovePirate for explicit approval.");
  const resume = process.env.FILMMAKER_PIRATE_APPROVE;
  const repair = process.env.FILMMAKER_PIRATE_REPAIR;
  const retry = process.env.FILMMAKER_PIRATE_RETRY_DRAFT;
  if ([retry, resume, repair].filter(Boolean).length > 1)
    throw Error("Choose only one pirate study action.");
  const parent = path.resolve(
    process.env.FILMMAKER_QUALIFICATION_DIR || "projects/pirate",
  );
  const existing = retry || resume || repair;
  let dir = existing
    ? path.resolve(existing)
    : path.join(parent, String(Date.now()));
  console.log("Private study directory", dir);
  if (!existing) await mkdir(parent, { recursive: true });
  const pass = resume ? "final" : "draft";
  const read = async (file: string) =>
    JSON.parse(await readFile(path.join(dir, file), "utf8"));
  if (resume) await pirateFinal(dir, environment, await read("draft.json"));
  else if (repair) dir = await repairPirate(dir, environment);
  else await pirateDraft(dir, environment, !!retry);
  const report = await read("study.json");
  console.log(pass, report.decision, JSON.stringify(report.warnings));
  console.log("Creative review", report.attempts.at(-1).reviewStatus);
  if (!resume) console.log("Review draft.mp4 before approving this cut.");
});
