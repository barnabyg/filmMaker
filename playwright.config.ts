import { desktop, desktopSetups } from "./tests/desktop.ts";
import { defineConfig } from "@playwright/test";

// Group expensive files by summed test seconds from Actions runs 52823336649
// and 52824300005. The sixth runner takes all remaining and new tests.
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

const layoutFiles = "**/desktop-*.spec.ts";
const channel = process.env.PLAYWRIGHT_CHANNEL;
const engines = ["chromium", "firefox"] as const;
const lastWorkflowGroup = groups.length + 1;
const shard = Number(process.env.VERIFY_SHARD || 0);

function verificationGroup(index: number) {
  if (Number(process.env.VERIFY_TOTAL) !== lastWorkflowGroup + engines.length)
    throw new Error("Verify matrix and test groups disagree");
  if (index > lastWorkflowGroup && index <= lastWorkflowGroup + engines.length)
    return { workers: 3 };
  if (index === lastWorkflowGroup)
    return { testIgnore: [...groups.flat(), layoutFiles], workers: 3 };
  const testMatch = groups[index - 1];
  if (!testMatch) throw new Error("Invalid verification group");
  // The concurrent video encodes in pirate slow down with a third worker.
  return {
    testMatch,
    workers: testMatch.includes("**/pirate.spec.ts") ? 2 : 3,
  };
}

const layoutProjects = engines.flatMap((browserName, index) => {
  if (shard && shard !== lastWorkflowGroup + index + 1) return [];
  return desktopSetups.flatMap(({ screen, windowed, deviceScaleFactor }) =>
    [windowed, screen].map((viewport) => ({
      name: `${browserName}-${viewport.width}x${viewport.height}`,
      testMatch: layoutFiles,
      use: {
        browserName,
        screen,
        viewport,
        deviceScaleFactor,
        channel: browserName === "chromium" ? channel : undefined,
      },
    })),
  );
});

export default defineConfig({
  ...(shard ? verificationGroup(shard) : {}),
  reporter: shard ? "list" : undefined,
  testDir: "./tests",
  timeout: 120000,
  fullyParallel: true,
  maxFailures: process.env.CI ? 1 : 0,
  use: { viewport: desktop, screenshot: "only-on-failure" },
  projects: [
    ...(shard <= lastWorkflowGroup
      ? [
          {
            name: "chromium",
            ...(!shard && { testIgnore: layoutFiles }),
            use: { channel },
          },
        ]
      : []),
    ...(!shard || shard === lastWorkflowGroup
      ? [
          {
            name: "firefox",
            testMatch: "**/shot-editor.spec.ts",
            grep: /Wide studio/,
            use: { browserName: "firefox" as const },
          },
        ]
      : []),
    ...layoutProjects,
  ],
});
