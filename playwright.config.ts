import { desktop } from "./tests/desktop.ts";
import { defineConfig } from "@playwright/test";

// Group expensive files by summed test seconds from Actions runs 52823336649
// and 52824300005. The last runner takes all remaining and new tests.
const groups = [
  [
    "visual-review",
    "retake",
    "auto-refs",
    "sound",
    "h3-pairs",
    "film",
    "identities",
    "draft",
  ],
  ["pirate"],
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
    "validation",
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
  if (index === groups.length + 1)
    return { testIgnore: groups.flat(), workers: 3 };
  const testMatch = groups[index - 1];
  if (!testMatch) throw new Error("Invalid verification group");
  // The concurrent video encodes in pirate slow down with a third worker.
  return {
    testMatch,
    workers: testMatch.includes("**/pirate.spec.ts") ? 2 : 3,
  };
}

const shard = process.env.VERIFY_SHARD;

export default defineConfig({
  ...(shard && verificationGroup(Number(shard))),
  reporter: shard ? "list" : undefined,
  testDir: "./tests",
  timeout: 120000,
  fullyParallel: true,
  maxFailures: process.env.CI ? 1 : 0,
  use: { viewport: desktop },
  projects: [
    { name: "chromium", use: { channel: process.env.PLAYWRIGHT_CHANNEL } },
    ...(!shard || Number(shard) === groups.length + 1
      ? [
          {
            name: "firefox",
            testMatch: "**/shot-editor.spec.ts",
            grep: /Wide studio/,
            use: { browserName: "firefox" as const },
          },
        ]
      : []),
  ],
});
