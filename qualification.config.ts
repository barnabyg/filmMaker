import { desktop } from "./tests/desktop.ts";
import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./qualification",
  outputDir: "qualification-results",
  workers: 1,
  maxFailures: process.env.CI ? 1 : 0,
  use: {
    viewport: desktop,
    channel: process.env.PLAYWRIGHT_CHANNEL,
  },
});
