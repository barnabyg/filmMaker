import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Cut } from "../shared/film.ts";
import type { Take } from "../shared/types.ts";
import { verifyStudy, checkInputs } from "./h3-inputs.ts";
import type { StudyRun } from "./h3-protocol.ts";
import { inspectMedia } from "../server/media.ts";

const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

export async function savedPirate(
  dir: string,
  pass: "draft" | "final" = "draft",
) {
  const file = path.resolve(dir, `${pass}.mp4`);
  const {
    cut,
    takes,
    submissions,
    sha256,
  }: {
    cut: Cut;
    takes: Take[];
    submissions: { id: string; referenceHashes: string[] }[];
    sha256: string;
  } = JSON.parse(await readFile(path.join(dir, `${pass}.json`), "utf8"));
  if (hash(await readFile(file)) !== sha256)
    throw Error("Draft digest mismatch.");
  if (
    !uuid.test(cut.projectId) ||
    !Number.isSafeInteger(cut.id) ||
    (pass === "draft"
      ? cut.pass !== "draft"
      : cut.pass === "draft" || !cut.approvedDraftId) ||
    cut.status !== "ready" ||
    cut.takeIds.length !== cut.board.shots.length ||
    cut.board.brief.scenario !==
      "A 20-second film. A pirate captain at the wheel spots a sail, extends a brass telescope and sees another ship."
  )
    throw Error("Expected a saved pirate draft.");
  const project = path.join(dir, "library", cut.projectId);
  if (
    hash(await readFile(path.join(project, "exports", `cut-${cut.id}.mp4`))) !==
    sha256
  )
    throw Error("Draft differs from its saved export.");
  const media = await inspectMedia(file);
  if (
    Math.abs((media.frames ?? 0) - 480) > 1 ||
    Math.abs(media.duration - 20) > 1 / 24 ||
    media.fps !== 24 ||
    cut.settings.fps !== 24 ||
    media.width !== cut.settings.width ||
    media.height !== cut.settings.height ||
    !media.streams.includes("audio")
  )
    throw Error("Invalid pirate media.");
  const portraits = new Map<string, string>();
  for (const [i, id] of cut.takeIds.entries()) {
    const take = takes.find((t) => t.id === id);
    const submission = submissions.find((s) => s.id === id);
    if (
      !take ||
      take.shotId !== cut.board.shots[i].id ||
      take.projectId !== cut.projectId ||
      !take.references ||
      !isDeepStrictEqual(
        take.references.map((r) => r.image.sha256),
        submission?.referenceHashes,
      )
    )
      throw Error("Unmatched draft references.");
    for (const { role, image } of take.references) {
      if (!uuid.test(image.id) || image.mime !== "image/png")
        throw Error("Expected generated PNG references.");
      const bytes = await readFile(
        path.join(project, "images", `${image.id}.png`),
      );
      const digest = hash(bytes);
      if (digest !== image.sha256) throw Error("Changed reference bytes.");
      if (role === "Character") portraits.set(digest, bytes.toString("base64"));
    }
  }
  const [reference] = portraits.values();
  if (!reference) throw Error("Missing character reference.");
  return {
    file,
    sha256,
    cut,
    reference,
    takes,
    frames: media.frames ?? 0,
    portraitHashes: [...portraits.keys()],
  };
}

export async function savedStudy() {
  const dir = path.resolve("projects/h3-studies/h3-1798303133384");
  const run: StudyRun = JSON.parse(
    await readFile(path.join(dir, "run.json"), "utf8"),
  );
  if (run.attempts.length !== 10 || run.attempts.some((a) => a.failure))
    throw Error("Expected ten complete takes.");
  for (const shot of run.shots) checkInputs(run, shot);
  const { inputs, references } = await verifyStudy(dir, run);
  const clips = inputs.map((input) => ({
    ...input,
    file: path.resolve(dir, input.file),
    pass: run.attempts.find((a) => a.file === input.file)?.pass,
  }));
  return { clips, references };
}
