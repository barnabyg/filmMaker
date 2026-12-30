import { defineConfig } from "@playwright/test";

const shard = process.env.VERIFY_SHARD
  ? {
      current: Number(process.env.VERIFY_SHARD),
      total: Number(process.env.VERIFY_TOTAL),
    }
  : undefined;

export default defineConfig({
  shard,
  reporter: shard ? "list" : undefined,
  testDir: "./tests",
  timeout: 120000,
  fullyParallel: true,
  maxFailures: process.env.CI ? 1 : 0,
  use: { channel: process.env.PLAYWRIGHT_CHANNEL },
});
