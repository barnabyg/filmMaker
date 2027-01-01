import { deepStrictEqual } from "node:assert";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { h3Profile } from "../shared/h3.ts";
import type { Verdict } from "../shared/review-score.ts";
import type { Take } from "../shared/types.ts";
import { hash } from "./isolated-render.ts";
import { blindReview, reviewMedia } from "./order-blind.ts";
import { score } from "./order-score.ts";
import {
  cast,
  revisions,
  settings,
  validate,
  validateInputs,
} from "./order-trial.ts";

const [mode, folder = "projects/order-208", scores] = process.argv.slice(2);
const dir = path.resolve(folder);
const file = (i: number) => path.join(dir, `${i}.mp4`);
const json = async (name: string) =>
  JSON.parse(await readFile(path.join(dir, `${name}.json`), "utf8"));
const save = (name: string, value: unknown) =>
  writeFile(path.join(dir, `${name}.json`), JSON.stringify(value, null, 2), {
    flag: "wx",
  });
const manifest = await json("manifest");
validate(manifest.clips);
deepStrictEqual(
  [manifest.revisions, manifest.profile, manifest.settings],
  [revisions, h3Profile.id, settings],
);
const portraits = await Promise.all(
  cast.map(({ id }) => readFile(`examples/cast/${id}.png`)),
);
deepStrictEqual(
  manifest.portraits,
  portraits.map((bytes, i) => ({
    name: `${cast[i].id}.png`,
    sha256: hash(bytes),
  })),
);
const files = (await readdir(dir)).filter((f) => /^\d+\.json$/.test(f));
if (files.length > 24) throw Error("Render cap exceeded.");
const records: { take: Take; black: number[]; elapsedMs: number }[] = [];
for (let i = 0; i < files.length; i++) {
  const record = await json(String(i));
  validateInputs(manifest.clips[i], record.take, manifest.portraits);
  deepStrictEqual(hash(await readFile(file(i))), record.sha256);
  records.push(record);
}
const joins = Array.from(
  { length: Math.floor(records.length / 2) },
  (_, i) => 2 * i,
);
if (!joins.length) throw Error("No complete joins.");

if (mode === "blind") {
  const { key, html } = blindReview(
    portraits.map((p) => p.toString("base64")),
    joins.map((i) => ({
      wide: reviewMedia(file(i)),
      medium: reviewMedia(file(i + 1)),
      outgoing: reviewMedia(file(i), settings.frames - 1),
      incoming: reviewMedia(file(i + 1), 0),
    })),
  );
  await save("key", key);
  await writeFile(path.join(dir, "review.html"), html, { flag: "wx" });
} else if (mode === "evaluate") {
  process.env.FILMMAKER_LIBRARY = path.join(dir, "evaluation");
  const { evaluate } = await import("./order-evaluate.ts");
  for (const i of joins) {
    const name = `evaluation-${i}`;
    if (existsSync(path.join(dir, `${name}.json`))) continue;
    const evidence = await evaluate(manifest.clips[i].left, [
      file(i),
      file(i + 1),
    ]);
    await save(name, evidence);
    console.log(i, evidence.verdict, evidence.issue ?? "");
  }
} else if (mode === "report") {
  const samples: Verdict[][] = [];
  const verdicts = await Promise.all(
    joins.map(async (i) => {
      const name = `evaluation-${i}`;
      if (!existsSync(path.join(dir, `${name}.json`))) return "inconclusive";
      const report = await json(name);
      for (const j of [0, 1])
        samples[i + j] = report.orders[j].map(
          (f: { frame: number; verdict: Verdict }) =>
            records[i + j].black.includes(f.frame - j * settings.frames)
              ? "inconclusive"
              : f.verdict,
        );
      return report.verdict;
    }),
  );
  console.log(
    JSON.stringify(
      score(
        records,
        await json("key"),
        scores ? JSON.parse(await readFile(scores, "utf8")) : {},
        verdicts,
        samples,
      ),
      null,
      2,
    ),
  );
} else throw Error("Choose blind, evaluate or report.");
