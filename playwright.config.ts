import { defineConfig } from "@playwright/test";

// Group the costliest files by summed test seconds from Actions run 52823336649.
// The last runner takes the complement, including any new tests.
const groups = [
  ["visual-review", "retake", "auto-refs", "sound", "h3-pairs", "film"],
  ["pirate", "identities", "validation", "draft"],
  [
    "reveal",
    "affected",
    "cast-film",
    "cancel-film",
    "long-films",
    "h3-courier",
  ],
  [
    "draft-cut",
    "repair",
    "direct-final",
    "staging",
    "reliability",
    "planning",
    "selection",
  ],
  [
    "first-cut",
    "automatic",
    "recovery",
    "cast-render",
    "wan-final",
    "studio-updates",
    "continuity-state",
  ],
].map((names) => names.map((name) => `**/${name}.spec.ts`));

function verificationGroup(index: number) {
  if (Number(process.env.VERIFY_TOTAL) !== groups.length + 1)
    throw new Error("Verify matrix and test groups disagree");
  if (index === groups.length + 1) return { testIgnore: groups.flat() };
  const testMatch = groups[index - 1];
  if (!testMatch) throw new Error("Invalid verification group");
  return { testMatch };
}

const shard = process.env.VERIFY_SHARD;

export default defineConfig({
  ...(shard && verificationGroup(Number(shard))),
  workers: shard ? 3 : undefined,
  reporter: shard ? "list" : undefined,
  testDir: "./tests",
  timeout: 120000,
  fullyParallel: true,
  maxFailures: process.env.CI ? 1 : 0,
  use: { channel: process.env.PLAYWRIGHT_CHANNEL },
});
