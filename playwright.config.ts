import { defineConfig } from "@playwright/test";

const WEB = process.env.WEB_BASE ?? "http://localhost:3000";

export default defineConfig({
  testDir: "./playwright-tests",
  timeout: 30_000,
  retries: 0,
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: WEB,
    trace: "on-first-retry",
    // Use a headed browser in CI (disabled by default when not connected)
  },
  projects: [
    {
      name: "desktop",
      use: { viewport: { width: 1440, height: 900 } },
    },
    {
      name: "phone",
      use: { viewport: { width: 375, height: 667 } },
    },
  ],
});
