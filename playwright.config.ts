import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  timeout: 120000,
  fullyParallel: true,
  maxFailures: process.env.CI ? 1 : 0,
  use: { channel: process.env.PLAYWRIGHT_CHANNEL },
});
