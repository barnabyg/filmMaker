import { createServer } from "node:http";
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
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let current = media;
  let blue = media;
  let short = media;
  if (mixed) {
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
    blue = readFileSync(bluePath);
    const fragment = path.join(directory, "fragment.mp4");
    execFileSync(
      "ffmpeg",
      ["-v", "error", "-i", clip, "-t", "0.25", "-c:v", "libx264", fragment],
      { timeout: 60000 },
    );
    short = readFileSync(fragment);
  }
  const submissions: Array<
    Record<string, { class_type: string; inputs: Record<string, unknown> }>
  > = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "POST" && url.pathname === "/prompt") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      submissions.push(JSON.parse(Buffer.concat(chunks).toString()).prompt);
      if (mixed) {
        const prompt = submissions.at(-1)?.["5"].inputs.text;
        current =
          prompt === "Blue bell rings"
            ? blue
            : prompt === "Short fragment"
              ? short
              : media;
        if (submissions.length === 1) await held;
      }
      res.end(JSON.stringify({ prompt_id: "example" }));
      return;
    }
    if (url.pathname === "/history/example") {
      res.end(
        JSON.stringify({
          example: {
            status: { status_str: "success", completed: true },
            outputs: {
              "1": {
                images: [
                  { filename: "thumbnail.png", type: "temp", subfolder: "" },
                ],
              },
              "14": {
                images: [
                  { filename: "red.mp4", subfolder: "studio", type: "output" },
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
      url.searchParams.get("filename") === "red.mp4" &&
      url.searchParams.get("subfolder") === "studio"
    ) {
      res.end(broken ? Buffer.from("invalid video") : current);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing port");
  return {
    url: `http://127.0.0.1:${address.port}`,
    submissions,
    release,
    media,
    stop: () =>
      new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      ),
  };
}
