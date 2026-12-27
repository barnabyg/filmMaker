// Stand-in for the local whisper-cli executable. Synthetic tones, no model.
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const args = process.argv.slice(2);
assert(args.includes("--no-gpu"));
assert(args.includes("--output-json"));
assert.equal(args[args.indexOf("--language") + 1], "auto");
const shots = [
  [
    { text: "this is yours", offsets: { from: 250, to: 1450 } },
    { text: "This is mine.", offsets: { from: 1700, to: 2900 } },
  ],
  [{ text: "Merci beaucoup!", offsets: { from: 250, to: 1050 } }],
];
const inputs = args.filter((x) => x.endsWith(".wav"));
assert.equal(inputs.length, 2);
for (const [i, path] of inputs.entries()) {
  const clip = readFileSync(path);
  assert.equal(clip.toString("ascii", 0, 4), "RIFF");
  assert.equal(clip.readUInt32LE(24), 16000);
  assert.equal(clip.readUInt16LE(22), 1);
  assert.equal(clip.length - clip.indexOf("data") - 8, 5 * 32000);
  writeFileSync(
    `${path}.json`,
    JSON.stringify({
      result: { language: "en" },
      transcription: shots[i],
    }),
  );
}
