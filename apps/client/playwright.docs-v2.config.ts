import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.DOCS_DEMO_BASE_URL ?? "http://localhost:3102";

export default defineConfig({
  testDir: "./e2e",
  testMatch: /docs-screenshots-v2\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL,
    actionTimeout: 15_000,
    navigationTimeout: 45_000,
    trace: "retain-on-failure",
    launchOptions: { channel: "chrome" },
    timezoneId: "Asia/Shanghai",
  },
  projects: [
    {
      name: "docs-v2-web",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 960 },
        deviceScaleFactor: 1,
      },
    },
  ],
});
