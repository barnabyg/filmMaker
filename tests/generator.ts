import { createServer } from "node:http";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
export async function startGenerator(directory: string, broken = false) {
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
  const submissions: Array<
    Record<string, { class_type: string; inputs: Record<string, unknown> }>
  > = [];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "POST" && url.pathname === "/prompt") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      submissions.push(JSON.parse(Buffer.concat(chunks).toString()).prompt);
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
      res.end(broken ? Buffer.from("invalid video") : media);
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
    media,
    stop: () =>
      new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      ),
  };
}
