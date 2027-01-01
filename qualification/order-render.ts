import { deepStrictEqual } from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { backend } from "../server/generator.ts";
import { h3Graph, h3Loaders } from "../server/h3.ts";
import { h3Profile } from "../shared/h3.ts";
import type { Take } from "../shared/types.ts";
import { startStudio } from "../tests/studio.ts";
import { fetchLocal, hash } from "./isolated-render.ts";
import { configuredPortable } from "./local-studio.ts";
import {
  cast,
  persistentBlack,
  plan,
  revisions,
  settings,
  validate,
  validateInputs,
} from "./order-trial.ts";

const dir = path.resolve("projects/order-208");
const save = (name: string, data: unknown) =>
  writeFile(path.join(dir, `${name}.json`), JSON.stringify(data, null, 2), {
    flag: "wx",
  });
const json = async (url: string, data?: object) =>
  (
    await fetchLocal(
      url,
      data && {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      },
    )
  ).json();

if (process.env.COMFYUI_URL !== "http://127.0.0.1:8189")
  throw Error("Use the dedicated generator.");
const portable = await configuredPortable();
const { devices, system } = await json(`${backend}/system_stats`);
const clips = plan();
validate(clips);
await mkdir(path.dirname(dir), { recursive: true });
await mkdir(dir);
const studio = await startStudio(path.join(dir, "library"), backend, {
  FILMMAKER_MANAGE_QWEN: "0",
  FILMMAKER_COMFYUI_PORTABLE: portable,
});
try {
  const projects = `${studio.url}/api/projects`;
  const project = `${projects}/${(await json(projects, { name: "Screen order" })).id}`;
  const references = [];
  const members = [];
  const portraits = [];
  for (const member of cast) {
    const name = `${member.id}.png`;
    const bytes = await readFile(`examples/cast/${name}`);
    const { id, sha256 } = await (
      await fetchLocal(`${project}/images?name=${name}`, {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: new Uint8Array(bytes),
      })
    ).json();
    deepStrictEqual(sha256, hash(bytes));
    portraits.push({ name, sha256 });
    members.push({ ...member, portraitIds: [id], defaultPortraitId: id });
    references.push({ role: "Character", memberId: member.id, imageId: id });
  }
  const board = `${project}/storyboard`;
  await json(board, { ...(await json(board)), cast: members });
  const profile = h3Profile.id;
  await save("manifest", {
    clips,
    profile,
    settings,
    revisions,
    portraits,
    portable,
    backend,
    devices,
    version: system.comfyui_version,
  });
  const frames: number[][] = [];
  for (const [i, clip] of clips.entries()) {
    const { queue_running, queue_pending } = await json(`${backend}/queue`);
    if (queue_running.length || queue_pending.length)
      throw Error("Dedicated queue occupied.");
    const start = Date.now();
    const { seed, prompt } = clip;
    const url = `${project}/takes`;
    let take: Take = await json(url, {
      profile,
      settings,
      seed,
      prompt,
      references,
    });
    await save(`${i}-request`, { start, take });
    while (take.status !== "ready") {
      if (
        ["failed", "review", "blocked", "cancelled"].includes(take.status) ||
        Date.now() - start > 5400000
      )
        throw Error(take.error ?? take.status);
      await wait(1500);
      take = (await json(url)).find((t: Take) => t.id === take.id);
    }
    const elapsedMs = Date.now() - start;
    const job = take.submission?.promptId;
    if (!job) throw Error("Missing job.");
    const graph = (await json(`${backend}/history/${job}`))[job].prompt[2];
    const expected = h3Graph(take);
    for (const [j, portrait] of portraits.entries()) {
      const image: string = graph[h3Loaders[j]].inputs.image;
      expected[h3Loaders[j]].inputs.image = image;
      const query = new URLSearchParams({
        type: "input",
        filename: path.posix.basename(image),
        subfolder: path.posix.dirname(image),
      });
      deepStrictEqual(
        hash(
          Buffer.from(
            await (await fetchLocal(`${backend}/view?${query}`)).arrayBuffer(),
          ),
        ),
        portrait.sha256,
      );
    }
    deepStrictEqual(graph, expected);
    validateInputs(clip, take, portraits);
    const media = take.media;
    deepStrictEqual(
      [media?.width, media?.height, media?.frames, media?.fps],
      [512, 288, 243, 24],
    );
    const bytes = Buffer.from(
      await (
        await fetchLocal(`${studio.url}/api/takes/${take.id}/media`)
      ).arrayBuffer(),
    );
    const file = path.join(dir, `${i}.mp4`);
    await writeFile(file, bytes, { flag: "wx" });
    const scan = spawnSync(
      "ffmpeg",
      [
        "-hide_banner",
        "-xerror",
        "-i",
        file,
        "-vf",
        "blackframe=amount=98:threshold=32",
        "-an",
        "-f",
        "null",
        "-",
      ],
      { encoding: "utf8", timeout: 120000 },
    );
    if (scan.status !== 0) throw scan.error ?? Error(scan.stderr);
    const black = Array.from(
      scan.stderr.matchAll(/blackframe.*?frame:(\d+)/g),
      (m) => Number(m[1]),
    );
    await save(String(i), {
      take,
      graph,
      elapsedMs,
      sha256: hash(bytes),
      black,
    });
    console.log(i, elapsedMs, black.length, "black frames");
    frames.push(black);
    if (persistentBlack(frames)) {
      console.log("Stopped after two consecutive black joins.");
      break;
    }
  }
} finally {
  await studio.stop();
}
