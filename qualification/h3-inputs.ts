import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import graph from "../profiles/h3-ref2va-v1.json" with { type: "json" };
import { inspectMedia, nativeMediaProblem } from "../server/media.ts";
import { planned, profile, passes, type StudyRun } from "./h3-protocol.ts";

const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

export function checkInputs(
  { attempts, template, profile }: StudyRun,
  shot: StudyRun["shots"][number],
) {
  const pair = attempts.filter((a) => a.shot === shot.id);
  for (const { pass, graph, take, referenceHashes, failure } of pair) {
    if (failure && !graph) continue;
    const expected = structuredClone(template);
    expected["92"].inputs.filename_prefix = `filmMaker/${take?.id}`;
    expected["129"].inputs.noise_seed = shot.seed;
    Object.assign(expected["136"].inputs, {
      prompt: shot.prompt,
      width: pass === "draft" ? 512 : 1024,
      height: pass === "draft" ? 288 : 576,
    });
    for (const loader of ["137", "139"])
      expected[loader].inputs.image = graph?.[loader].inputs.image;
    if (
      !isDeepStrictEqual(graph, expected) ||
      take?.profile !== profile ||
      !isDeepStrictEqual(
        take?.references?.map((r) => r.role),
        ["Character", "Setting"],
      ) ||
      !isDeepStrictEqual(
        take.references?.map((r) => r.image.sha256),
        referenceHashes,
      ) ||
      !isDeepStrictEqual(
        referenceHashes,
        pair.find((a) => a.referenceHashes)?.referenceHashes,
      )
    )
      throw Error(
        `Unmatched inputs for ${shot.id} ${pass}. Check the submitted graph and ordered references.`,
      );
  }
}
// Only pass the opaque file, the frozen shot and its source digest to
// the scoring loop. Never use a previous review as the scoring plan.
export async function verifyStudy(dir: string, study: StudyRun) {
  if (
    study.profile !== profile ||
    !isDeepStrictEqual(study.template, graph) ||
    !isDeepStrictEqual(study.shots, planned) ||
    !isDeepStrictEqual(study.passes, passes)
  )
    throw Error("Study differs from the frozen H3 protocol.");
  const references = await Promise.all(
    ["rider.jpg", "signal-box.jpg"].map((file) =>
      readFile(path.join("examples/cyclist", file)),
    ),
  );
  const hashes = references.map(hash);
  const seen = new Set<string>();
  const inputs = [];
  for (const shot of planned)
    for (const size of passes) {
      const matches = study.attempts.filter(
        (a) => a.shot === shot.id && a.pass === size.pass,
      );
      if (matches.length !== 1)
        throw Error("Expected one attempt per shot and pass.");
      const { file, id, take, failure, elapsedMs, referenceHashes } =
        matches[0];
      if (!Number.isFinite(elapsedMs) || elapsedMs <= 0)
        throw Error("Missing measured render time.");
      if (failure) continue;
      if (
        take?.status !== "ready" ||
        take.prompt !== shot.prompt ||
        take.seed !== shot.seed ||
        !isDeepStrictEqual(referenceHashes, hashes) ||
        !uuid.test(take.projectId) ||
        !uuid.test(take.id) ||
        !uuid.test(id) ||
        file !== `${id}.mp4` ||
        seen.has(file) ||
        take.settings.frames !== 243 ||
        take.settings.fps !== 24 ||
        nativeMediaProblem(take, size)
      )
        throw Error("Invalid frozen take inputs or media metadata.");
      seen.add(file);
      const source = path.join(dir, file);
      const sha256 = hash(await readFile(source));
      if (
        sha256 !==
        hash(
          await readFile(
            path.join(
              dir,
              "library",
              take.projectId,
              "takes",
              `${take.id}.mp4`,
            ),
          ),
        )
      )
        throw Error(`Media does not match its library copy: ${file}`);
      const media = await inspectMedia(source);
      if (nativeMediaProblem({ ...take, media }, size))
        throw Error(`Invalid decoded media: ${file}`);
      inputs.push({ file, sha256, shot });
    }
  return { inputs, references: references.map((b) => b.toString("base64")) };
}
