import { execFileSync } from "node:child_process";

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
