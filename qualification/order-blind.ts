import { execFileSync } from "node:child_process";
import { randomInt, randomUUID } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";

type Pair = {
  wide: string;
  medium: string;
  outgoing: string;
  incoming: string;
};

export function blindReview<T extends Pair>(
  portraits: string[],
  pairs: T[],
  draw: (n: number) => number = randomInt,
) {
  const order = pairs.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = draw(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  const key: Record<string, number> = {};
  const options = (
    field: string,
    label: string,
    values = ["yes", "no", "unknown"],
  ) =>
    `<label>${label} <select name="${field}" required><option value="">Choose</option>${values.map((v) => `<option>${v}</option>`).join("")}</select></label>`;
  const clip = (video: string, still: string, boundary: string) => `
<section>
<video controls preload="metadata" src="data:video/mp4;base64,${video}"></video>
${options("identityLoss", "Lost an identity?")}
${options("swap", "Swapped places within this video?")}
${options("unreadable", "Any unjudgeable frames?")}
<h3>${boundary}</h3>
<img src="data:image/png;base64,${still}" alt="${boundary}">
${options("left", "Who is on the viewer’s left here?", ["Alice", "Bob", "unknown"])}
</section>`;
  const html = `<!doctype html>
<html lang="en"><meta charset="utf-8"><title>Screen order review</title>
<style>body{font:17px/1.5 system-ui;background:#faf9f7;color:#202529;max-width:1080px;margin:auto;padding:2em}figure{display:inline-grid;margin:0 2em 0 0}figure img{height:130px}article{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,370px),1fr));gap:24px}video,section img{width:100%}label{display:flex;justify-content:space-between;margin:.4em 0}select,button{font:inherit;padding:.2em .6em}button{margin-top:2em;background:#205d54;color:white}</style>
<h1>Screen order review</h1>
<figure><img src="data:image/png;base64,${portraits[0]}" alt="Alice">Alice</figure><figure><img src="data:image/png;base64,${portraits[1]}" alt="Bob">Bob</figure>
<p>Score only what you see. Ignore voices. Watch each video from start to finish. Count a swap only if the people change sides during that video. Record identity loss separately and flag any frames where the order is unreadable, including black frames.</p>
<p>Use the stills to judge the cut. A change between videos does not count as a swap. For each still, identify the person on the left only if both people are clear. Use unknown whenever you cannot tell.</p>
<form>${order
    .map((index, i) => {
      const id = randomUUID();
      key[id] = index;
      const { wide, medium, outgoing, incoming } = pairs[index];
      return `<h2>Join ${i + 1}</h2><article id="${id}">${clip(wide, outgoing, "Last frame before cut")}${clip(medium, incoming, "First frame after cut")}</article>`;
    })
    .join("")}
<button>Save scores</button></form>
<script>
document.querySelector("form").onsubmit=event=>{
event.preventDefault();
const scores={};
for (const pair of document.querySelectorAll("article")){
scores[pair.id]=Array.from(pair.querySelectorAll("section"),section=>Object.fromEntries(Array.from(section.querySelectorAll("select"),field=>[field.name,field.value])));
}
const link=document.createElement("a");
link.href=URL.createObjectURL(new Blob([JSON.stringify(scores,null,2)],{type:"application/json"}));
link.download="scores.json";
link.click();
};
</script></html>`;
  return { key, html };
}

// ComfyUI embeds the prompt in MP4 container metadata. A seekable MP4
// retains the original edit list and duration when copied without the tags.
export function reviewMedia(file: string, frame?: number) {
  const temp = path.join(path.dirname(file), `${randomUUID()}.mp4`);
  const output =
    frame === undefined
      ? [
          "-map",
          "0:v:0",
          "-map",
          "0:a:0?",
          "-c",
          "copy",
          "-movflags",
          "faststart",
          temp,
        ]
      : [
          "-vf",
          `select=eq(n\\,${frame})`,
          "-frames:v",
          "1",
          "-c:v",
          "png",
          "-f",
          "image2pipe",
          "pipe:1",
        ];
  try {
    const data = execFileSync(
      "ffmpeg",
      [
        "-nostdin",
        "-v",
        "error",
        "-xerror",
        "-i",
        file,
        "-map_metadata",
        "-1",
        "-map_chapters",
        "-1",
        ...output,
      ],
      { timeout: 120000, windowsHide: true },
    );
    const bytes = frame === undefined ? readFileSync(temp) : data;
    if (!bytes.length) throw Error("Missing review media.");
    return bytes.toString("base64");
  } finally {
    if (frame === undefined) rmSync(temp, { force: true });
  }
}
