import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { startStudio } from "../tests/studio.ts";
import { h3Profile } from "../shared/h3.ts";
import type { Take } from "../shared/types.ts";
import { h3Graph } from "../server/h3.ts";
import { references, type Planned } from "./isolated-plan.ts";
import { monitor, source } from "./motion-memory.ts";

export const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
export async function fetchLocal(url: string, options?: RequestInit) {
  const r = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(120000),
    redirect: "error",
  });
  if (!r.ok) throw Error(`HTTP ${r.status} ${await r.text()}`);
  return r;
}
export async function generate(
  dir: string,
  backend: string,
  planned: Planned[],
  pictures: Record<keyof typeof references, Buffer>,
) {
  const studio = await startStudio(path.join(dir, "library"), backend, {
    FILMMAKER_MANAGE_QWEN: "0",
  });
  try {
    const post = async (url: string, data: object) =>
      (
        await fetchLocal(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(data),
        })
      ).json();
    const projects = `${studio.url}/api/projects`;
    const { id } = await post(projects, { name: "Isolated movement samples" });
    const url = `${projects}/${id}`;
    const images = new Map<string, string>();
    for (const role of ["Character", "Setting"] as const) {
      const image = await (
        await fetchLocal(`${url}/images?name=${role}.png`, {
          method: "POST",
          headers: { "content-type": "application/octet-stream" },
          body: new Uint8Array(pictures[role]),
        })
      ).json();
      if (image.sha256 !== hash(pictures[role]))
        throw Error("Imported image changed.");
      images.set(role, image.id);
    }
    const portrait = images.get("Character");
    const captain = {
      id: "captain",
      name: "Captain",
      appearance: "",
      costume: "",
      portraitIds: [portrait],
      defaultPortraitId: portrait,
    };
    const storyboard = `${url}/storyboard`;
    await post(storyboard, {
      ...(await (await fetchLocal(storyboard)).json()),
      cast: [captain],
    });
    for (const shot of planned) {
      const queue = await (await fetchLocal(`${backend}/queue`)).json();
      if (queue.queue_running.length || queue.queue_pending.length)
        throw Error("Wait for the dedicated queue to become idle.");
      const settings = {
        ...h3Profile.settings,
        width: shot.width,
        height: shot.height,
      };
      const start = Date.now();
      const stats = { samples: 0, peakVramBytes: 0, memorySource: source() };
      const controller = new AbortController();
      const sampling = monitor(backend, stats, controller.signal);
      const record: Record<string, unknown> = { shot, started: start };
      const file = path.join(dir, shot.kind);
      try {
        const take: Take = await post(`${url}/takes`, {
          prompt: shot.prompt,
          profile: h3Profile.id,
          seed: shot.seed,
          settings,
          references: [
            {
              role: shot.role,
              imageId: images.get(shot.role),
              memberId: shot.role === "Character" ? captain.id : undefined,
            },
          ],
        });
        record.id = take.id;
        await writeFile(`${file}-submission.json`, JSON.stringify(record), {
          flag: "wx",
        });
        let current = take;
        while (current.status !== "ready") {
          if (
            ["failed", "review", "blocked", "cancelled"].includes(
              current.status,
            ) ||
            Date.now() - start > 90 * 60000
          )
            throw Error(
              current.error ??
                `Stopped during ${current.status}. Check the original job.`,
            );
          await wait(1500);
          const takes: Take[] = await (await fetchLocal(`${url}/takes`)).json();
          const found = takes.find((t) => t.id === take.id);
          if (!found) throw Error("Missing take.");
          current = found;
        }
        record.take = current;
        const job = current.submission?.promptId;
        if (!job) throw Error("Missing submission.");
        const history = await (
          await fetchLocal(`${backend}/history/${job}`)
        ).json();
        const graph = history[job]?.prompt?.[2];
        record.graph = graph;
        const expected = h3Graph(current);
        const image = graph?.["137"]?.inputs.image;
        if (typeof image !== "string") throw Error("Missing reference.");
        expected["137"].inputs.image = image;
        if (
          !isDeepStrictEqual(graph, expected) ||
          current.prompt !== shot.prompt ||
          current.seed !== shot.seed ||
          current.media?.width !== shot.width ||
          current.media?.height !== shot.height ||
          current.media?.frames !== 243 ||
          current.media?.fps !== 24
        )
          throw Error(
            "H3 history or native media did not match the frozen request.",
          );
        const query = new URLSearchParams({
          type: "input",
          filename: path.posix.basename(image),
          subfolder: path.posix.dirname(image),
        });
        const uploaded = Buffer.from(
          await (await fetchLocal(`${backend}/view?${query}`)).arrayBuffer(),
        );
        if (hash(uploaded) !== hash(pictures[shot.role]))
          throw Error("Submitted image changed.");
        record.referenceHash = hash(uploaded);
        const media = Buffer.from(
          await (
            await fetchLocal(`${studio.url}/api/takes/${take.id}/media`)
          ).arrayBuffer(),
        );
        await writeFile(`${file}.mp4`, media, { flag: "wx" });
        record.sha256 = hash(media);
        record.generatedSeconds = 243 / 24;
        if (!stats.samples) throw Error("Missing device readings.");
      } catch (error) {
        record.failure = String(error);
        throw error;
      } finally {
        controller.abort();
        await sampling;
        const elapsedMs = Date.now() - start;
        await writeFile(
          `${file}.json`,
          JSON.stringify({ ...record, ...stats, elapsedMs }, null, 2),
          { flag: "wx" },
        );
        console.log(
          shot.kind,
          elapsedMs,
          stats.peakVramBytes,
          record.failure ?? "captured",
        );
      }
    }
  } finally {
    await studio.stop();
  }
}

export async function savedReferences() {
  const dir = path.resolve("projects/pirate/1798377561932");
  const { savedPirate } = await import("./saved-footage.ts");
  const { cut, takes } = await savedPirate(dir);
  async function picture(role: keyof typeof references) {
    const ref = takes
      .flatMap((t) => t.references ?? [])
      .find((r) => r.role === role && r.image.sha256 === references[role]);
    if (!ref) throw Error(`Missing generated ${role}.`);
    const bytes = await readFile(
      path.join(dir, "library", cut.projectId, "images", `${ref.image.id}.png`),
    );
    if (hash(bytes) !== references[role]) throw Error("Reference mismatch.");
    return bytes;
  }
  return {
    Character: await picture("Character"),
    Setting: await picture("Setting"),
  };
}
