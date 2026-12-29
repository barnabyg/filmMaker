import { test } from "@playwright/test";
import { qualifyVoices } from "../qualification/voices.ts";
import { recording } from "./recording.ts";
import { startGenerator } from "./generator.ts";
import { h3Clip } from "./footage.ts";

test("Studio exports a two-voice conversation using the accepted H3 inputs", async ({
  page,
}, info) => {
  const service = await startGenerator(info.outputPath("backend"), false, true);
  try {
    service.release();
    service.outputOverrides.set(
      1,
      await h3Clip(info.outputPath("clip.mp4"), "512x288", "blue"),
    );
    await qualifyVoices(page, info, service.url, [
      recording("wav", 2, 330).buffer,
      recording("wav", 2, 660).buffer,
    ]);
  } finally {
    await service.stop();
  }
});
