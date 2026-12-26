// Stand-in for the local whisper-cli executable. Synthetic tones, no model.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const args = process.argv.slice(2);
assert(args.includes("--no-gpu"));
assert(args.includes("--output-json"));
assert.equal(args[args.indexOf("--language") + 1], "auto");
const lines = ["this is yours", "This is mine.", "Merci beaucoup!"];
const inputs = args.filter((x) => x.endsWith(".wav"));
assert.equal(inputs.length, 3);
for (const [i, path] of inputs.entries()) {
  const clip = readFileSync(path);
  assert.equal(clip.toString("ascii", 0, 4), "RIFF");
  assert.equal(clip.readUInt32LE(24), 16000);
  assert.equal(clip.readUInt16LE(22), 1);
  assert.equal(clip.length - clip.indexOf("data") - 8, i === 2 ? 25600 : 38400);
  writeFileSync(
    `${path}.json`,
    JSON.stringify({
      result: { language: "en" },
      transcription: [{ text: lines[i] }],
    }),
  );
}
