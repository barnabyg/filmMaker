import { execFileSync } from "node:child_process";
import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

export async function wanClip(file: string, size: string, frames = 81) {
  execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      `nullsrc=s=160x90:r=16,geq=lum='16+219*bitand(floor(N/pow(2,floor(X/20))),1)':cb=128:cr=128,scale=${size}:flags=neighbor`,
      "-frames:v",
      String(frames),
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      file,
    ],
    { timeout: 60000 },
  );
  return readFile(file);
}

export async function h3Clip(
  file: string,
  size: string,
  color: string,
  silent = false,
  toneSeconds = 10.125,
) {
  execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      color === "motion"
        ? `testsrc2=s=${size}:r=24:d=10.125`
        : `color=c=${color}:s=${size}:r=24:d=10.125`,
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=${silent ? 0 : 440}:duration=${toneSeconds}` +
        (toneSeconds < 10.125 ? ",apad=whole_dur=10.125" : ""),
      "-preset",
      "ultrafast",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      file,
    ],
    { timeout: 60000 },
  );
  return readFile(file);
}

export async function h3Shot(
  page: Page,
  endpoint: string,
  action: string,
  duration: number,
) {
  const image = await (
    await page.request.post(`${endpoint}/images?name=subject.png`, {
      headers: { "Content-Type": "application/octet-stream" },
      data: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jPSkAAAAASUVORK5CYII=",
        "base64",
      ),
    })
  ).json();
  return {
    profile: "h3-ref2va@1",
    duration,
    prompt: `<Picture 1> ${action}`,
    inputs: { references: [{ role: "Setting" as const, imageId: image.id }] },
  };
}

// Each of the eight bars encodes one bit of the native frame number.
export async function numberedTake(
  file: string,
  fragmented = false,
  nativeH3 = false,
) {
  execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      `nullsrc=s=160x96:r=24:d=${nativeH3 ? 10.125 : 10},geq=lum='16+219*bitand(floor(N/pow(2,floor(X/20))),1)':cb=128:cr=128${nativeH3 ? ",scale=512:288:flags=neighbor" : ""}`,
      "-f",
      "lavfi",
      "-i",
      `aevalsrc='if(between(t,2.5,2.75),0.5*sin(2*PI*440*t),0)':s=48000:d=${fragmented ? 12 : nativeH3 ? 10.125 : 10}`,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      ...(fragmented
        ? ["-movflags", "frag_keyframe+empty_moov", "-bf", "0"]
        : []),
      file,
    ],
    { timeout: 60000 },
  );
  return readFile(file);
}

export function frameNumbers(file: string | Buffer) {
  const bytes = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      typeof file === "string" ? file : "pipe:0",
      "-vf",
      "scale=8:1:flags=neighbor",
      "-pix_fmt",
      "gray",
      "-f",
      "rawvideo",
      "pipe:1",
    ],
    { timeout: 60000, input: Buffer.isBuffer(file) ? file : undefined },
  );
  const frames = [];
  for (let i = 0; i < bytes.length; i += 8)
    frames.push(
      bytes
        .subarray(i, i + 8)
        .reduce((n, value, bit) => (value > 128 ? n + 2 ** bit : n), 0),
    );
  return frames;
}

export function footage(
  color: string,
  seconds: number,
  audio: boolean | "silent",
) {
  return execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      `color=c=${color}:s=128x80:r=${audio ? 24 : 16}:d=${seconds}`,
      ...(audio
        ? [
            "-f",
            "lavfi",
            "-i",
            `sine=frequency=${audio === "silent" ? 0 : 440}:duration=${seconds}`,
            "-c:a",
            "aac",
          ]
        : []),
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "frag_keyframe+empty_moov",
      "-f",
      "mp4",
      "pipe:1",
    ],
    { timeout: 60000 },
  );
}
