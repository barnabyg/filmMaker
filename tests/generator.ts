import { readFileSync as readFixture } from "node:fs";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import type { Duplex } from "node:stream";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
export async function startGenerator(
  directory: string,
  broken = false,
  mixed = false,
) {
  mkdirSync(directory, { recursive: true });
  const clip = path.join(directory, "red.mp4");
  execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=red:s=160x96:r=16:d=1",
      "-pix_fmt",
      "yuv420p",
      "-c:v",
      "libx264",
      clip,
    ],
    { timeout: 60000 },
  );
  const media = readFileSync(clip);
  let firstHistoryRequested = false;
  let releaseFirst = () => {};
  const firstHeld = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let current = media;
  let short = media;
  const bluePath = path.join(directory, "blue.mp4");
  execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=blue:s=128x80:r=24:d=1",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=1",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      bluePath,
    ],
    { timeout: 60000 },
  );
  const blue = readFileSync(bluePath);
  if (mixed) {
    const fragment = path.join(directory, "fragment.mp4");
    execFileSync(
      "ffmpeg",
      ["-v", "error", "-i", clip, "-t", "0.25", "-c:v", "libx264", fragment],
      { timeout: 60000 },
    );
    short = readFileSync(fragment);
  }
  const outputOverrides = new Map<number, Buffer>();
  const wanByLength = new Map<number, Buffer>();
  const submissions: Array<
    Record<string, { class_type: string; inputs: Record<string, unknown> }>
  > = [];
  const faults = {
    freeVram: 2048,
    totalVram: 8192,
    busyQueue: false,
    rejectSetting: false,
    rejectSubmission: 0,
    missingNode: "",
    audioSlots: 3,
    h3Width: { min: 32, max: 4096 },
    holdResponse: false,
    dropResponse: false,
    revealHistory: false,
    unavailableQueue: false,
    unavailableUploads: 0,
    lostMediaResponses: 0,
    forgetHistory: false,
    malformedHistory: false,
    incompleteHistory: false,
    holdMedia: false,
    holdFirst: false,
    holdHistory: 0,
    holdSecond: false,
    holdInventoryAfter: 0,
  };
  let mediaRequests = 0;
  const entries = () =>
    submissions.map((graph, i) => [i, String(i + 1), graph, {}, []]);
  const inputs = new Map<string, Buffer>();
  const uploads: string[] = [];
  const gpuEvents: string[] = [];
  const observers = new Map<string, Duplex>();
  let clientId = "";
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/free") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const data = JSON.parse(Buffer.concat(chunks).toString());
      if (!data.unload_models || !data.free_memory)
        return res.writeHead(400).end();
      gpuEvents.push("free");
      return res.end("{}");
    }
    if (url.pathname === "/system_stats") {
      gpuEvents.push("released");
      return res.end(
        JSON.stringify({
          devices: [
            {
              torch_vram_total: 0,
              vram_total: faults.totalVram,
              vram_free: faults.freeVram,
            },
          ],
        }),
      );
    }
    if (req.method === "POST" && url.pathname === "/upload/image") {
      if (faults.unavailableUploads > 0) {
        faults.unavailableUploads--;
        res.writeHead(503).end();
        return;
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const form = await new Response(Buffer.concat(chunks), {
        headers: { "content-type": req.headers["content-type"] ?? "" },
      }).formData();
      const image = form.get("image");
      if (!(image instanceof File)) {
        res.writeHead(400);
        res.end();
        return;
      }
      const name = `accepted-${uploads.length + 1}${image.type.startsWith("audio/") ? path.extname(image.name) : ".png"}`,
        subfolder = "remote/inputs";
      inputs.set(
        `${subfolder}/${name}`,
        Buffer.from(await image.arrayBuffer()),
      );
      uploads.push(name);
      res.end(JSON.stringify({ name, subfolder, type: "input" }));
      return;
    }
    if (url.pathname === "/view" && url.searchParams.get("type") === "input") {
      const bytes = inputs.get(
        url.searchParams.get("subfolder") +
          "/" +
          url.searchParams.get("filename"),
      );
      res.writeHead(bytes ? 200 : 404);
      res.end(bytes);
      return;
    }
    if (url.pathname === "/object_info") {
      if (
        faults.holdInventoryAfter &&
        submissions.length >= faults.holdInventoryAfter
      ) {
        await held;
      }
      const specs: Record<
        string,
        { input: { required: Record<string, [string[]]> } }
      > = {};
      for (const f of [
        "wan-text-v1",
        "wan-opening-v1",
        "wan-opening-still-v1",
        "h3-ref2va-v1",
        "h3-ref2va-v3",
      ]) {
        const graph = JSON.parse(
          readFixture(`profiles/${f}.json`, "utf8"),
        ) as Record<
          string,
          { class_type: string; inputs: Record<string, unknown> }
        >;
        for (const node of Object.values(graph)) {
          specs[node.class_type] ??= { input: { required: {} } };
          const spec = specs[node.class_type];
          for (const key of [
            "unet_name",
            "clip_name",
            "vae_name",
            "lora_name",
          ]) {
            const val = node.inputs[key];
            if (typeof val === "string") {
              spec.input.required[key] ??= [[]];
              spec.input.required[key][0].push(val);
            }
          }
        }
      }
      specs.LoraLoaderModelOnly.input.required.lora_name[0].push(
        "night-rider.safetensors",
      );
      delete specs[faults.missingNode];
      const h3 = specs.MiniMaxH3ReferenceToVideo;
      if (h3) {
        Object.assign(h3.input.required, { width: ["INT", faults.h3Width] });
        Object.assign(h3.input, {
          optional: {
            audio_vae: ["VAE"],
            ...(faults.audioSlots && {
              ref_audios: [
                "COMFY_AUTOGROW_V3",
                {
                  template: {
                    prefix: "ref_audio_",
                    max: faults.audioSlots,
                    input: { required: { ref_audio: ["AUDIO"] } },
                  },
                },
              ],
            }),
          },
        });
      }
      if (specs.LoadAudio)
        Object.assign(specs.LoadAudio.input.required, { audio: ["COMBO"] });
      res.end(JSON.stringify(specs));
      return;
    }
    if (req.method === "POST" && url.pathname === "/prompt") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString());
      clientId = body.client_id;
      const graph: (typeof submissions)[number] = body.prompt;
      if (faults.rejectSetting && submissions.length === 1 && graph["113"])
        return res.writeHead(400).end("Setting generation failed");
      // This backend can resolve only the input bytes received through HTTP.
      if (
        Object.values(graph).some(
          (node) =>
            (node.class_type === "LoadImage" &&
              !inputs.has(String(node.inputs.image))) ||
            (node.class_type === "LoadAudio" &&
              !inputs.has(String(node.inputs.audio))),
        )
      ) {
        res.writeHead(400);
        res.end("Missing uploaded image");
        return;
      }
      submissions.push(graph);
      if (faults.rejectSubmission === submissions.length)
        return res.writeHead(400).end("Generator rejected shot");
      gpuEvents.push("submit");
      const prompt = graph["5"]?.inputs.text;
      if (prompt === "Cyclist stops") {
        current = execFileSync(
          "ffmpeg",
          [
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=red:s=160x96:r=16:d=1",
            "-vf",
            "drawbox=c=lime:t=fill:enable='eq(n,7)'",
            "-c:v",
            "libx264",
            "-movflags",
            "frag_keyframe+empty_moov",
            "-f",
            "mp4",
            "pipe:1",
          ],
          { timeout: 60000 },
        );
        await held;
      } else if (prompt === "Cyclist dismounts") {
        const image = inputs.get(String(graph["15"].inputs.image));
        current = execFileSync(
          "ffmpeg",
          [
            "-v",
            "error",
            "-f",
            "image2pipe",
            "-i",
            "pipe:0",
            "-vf",
            "tpad=stop_mode=clone:stop_duration=6,fps=16",
            "-frames:v",
            String(graph["7"].inputs.length),
            "-pix_fmt",
            "yuv420p",
            "-c:v",
            "libx264",
            "-movflags",
            "frag_keyframe+empty_moov",
            "-f",
            "mp4",
            "pipe:1",
          ],
          { input: image, timeout: 60000 },
        );
      } else if (mixed) {
        current =
          prompt === "Blue bell rings"
            ? blue
            : prompt === "Short fragment"
              ? short
              : media;
        if (submissions.length === 1) await held;
      }
      if (faults.dropResponse) {
        res.destroy();
        return;
      }
      if (faults.holdResponse) await held;
      res.end(JSON.stringify({ prompt_id: String(submissions.length) }));
      return;
    }
    if (url.pathname === "/queue") {
      res.end(
        JSON.stringify({
          queue_running: faults.unavailableQueue
            ? []
            : entries().filter(
                (_, i) => submissions[i]["14"] || submissions[i]["92"],
              ),
          queue_pending: faults.busyQueue ? [[1, "another-render", {}]] : [],
        }),
      );
      return;
    }
    if (url.pathname === "/history") {
      res.end(
        JSON.stringify(
          faults.revealHistory
            ? Object.fromEntries(
                entries().map((entry) => [entry[1], { prompt: entry }]),
              )
            : {},
        ),
      );
      return;
    }
    if (/^\/history\/\d+$/.test(url.pathname)) {
      if (faults.malformedHistory) return res.end("{");
      if (faults.incompleteHistory)
        return res.end(
          JSON.stringify({
            [path.basename(url.pathname)]: {
              prompt: entries()[Number(path.basename(url.pathname)) - 1],
              status: { status_str: "success", completed: true },
              outputs: {},
            },
          }),
        );
      if (faults.holdFirst && url.pathname === "/history/1") {
        firstHistoryRequested = true;
        await firstHeld;
      }
      if (url.pathname === `/history/${faults.holdHistory}`) await held;
      if (faults.holdSecond && url.pathname === "/history/2") {
        // Send one matching step followed by an unrelated job on the same stream.
        for (const prompt_id of ["2", "other"]) {
          const message = Buffer.from(
            JSON.stringify({
              type: "progress",
              data: {
                prompt_id,
                node: "10",
                value: prompt_id === "2" ? 3 : 7,
                max: 8,
              },
            }),
          );
          observers
            .get(clientId)
            ?.write(
              Buffer.concat([Buffer.from([0x81, message.length]), message]),
            );
        }
        await held;
      }
      if (faults.forgetHistory) {
        res.end("{}");
        return;
      }
      res.end(
        JSON.stringify({
          [url.pathname.split("/").at(-1) as string]: {
            prompt: entries()[Number(url.pathname.split("/").at(-1)) - 1],
            status: { status_str: "success", completed: true },
            outputs: {
              ...(submissions[Number(url.pathname.split("/").at(-1)) - 1]?.[
                "113"
              ] && {
                "113": {
                  images: [
                    {
                      filename: "opening.png",
                      subfolder: "studio",
                      type: "output",
                    },
                  ],
                },
              }),
              "1": {
                images: [
                  { filename: "thumbnail.png", type: "temp", subfolder: "" },
                ],
              },
              [submissions.at(-1)?.["92"] ? "92" : "14"]: {
                images: [
                  {
                    filename: submissions.at(-1)?.["92"]
                      ? "room.mp4"
                      : "red.mp4",
                    subfolder: "studio",
                    type: "output",
                  },
                ],
              },
            },
          },
        }),
      );
      return;
    }
    if (
      url.pathname === "/view" &&
      url.searchParams.get("filename") === "opening.png" &&
      url.searchParams.get("type") === "output" &&
      url.searchParams.get("subfolder") === "studio"
    ) {
      res.end(
        Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
          "base64",
        ),
      );
      return;
    }
    if (
      url.pathname === "/view" &&
      ["red.mp4", "room.mp4"].includes(
        url.searchParams.get("filename") ?? "",
      ) &&
      url.searchParams.get("subfolder") === "studio"
    ) {
      mediaRequests++;
      if (faults.lostMediaResponses > 0) {
        faults.lostMediaResponses--;
        res.writeHead(200, { "content-length": media.length });
        res.write(media.subarray(0, 40));
        res.socket?.destroySoon();
        return;
      }
      if (faults.holdMedia) await held;
      res.end(
        broken || submissions.at(-1)?.["5"]?.inputs.text === "Damaged source"
          ? Buffer.from("invalid video")
          : (outputOverrides.get(submissions.length) ??
              wanByLength.get(
                Number(submissions.at(-1)?.["7"]?.inputs.length),
              ) ??
              (url.searchParams.get("filename") === "room.mp4"
                ? blue
                : current)),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  server.on("upgrade", (req, socket) => {
    const id = new URL(req.url ?? "/", "http://localhost").searchParams.get(
      "clientId",
    );
    if (!faults.holdSecond || !id) return socket.destroy();
    const accept = createHash("sha1")
      .update(
        req.headers["sec-websocket-key"] +
          "258EAFA5-E914-47DA-95CA-C5AB0DC85B11",
      )
      .digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    // A restarted studio reconnects with the same take ID. Retire the old
    // stream even if the peer has only half-closed its upgraded connection.
    observers.get(id)?.destroy();
    observers.set(id, socket);
    socket.on("end", () => socket.destroy());
    socket.on("data", () => socket.end());
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      if (observers.get(id) === socket) observers.delete(id);
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    submissions,
    gpuEvents,
    faults,
    get mediaRequests() {
      return mediaRequests;
    },
    outputOverrides,
    wanByLength,
    get firstHistoryRequested() {
      return firstHistoryRequested;
    },
    releaseFirst,
    release,
    inputs,
    uploads,
    media,
    stop: () => {
      for (const socket of observers.values()) socket.destroy();
      return new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      );
    },
  };
}
