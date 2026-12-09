import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e", testMatch: /athlete-memory-document\.spec\.ts/, workers: 1,
  timeout: 60_000, expect: { timeout: 15_000 },
  use: { baseURL: "http://localhost:3017", launchOptions: { channel: "chrome" } },
  webServer: {
    command: "NODE_OPTIONS=--no-experimental-webstorage NEXT_PUBLIC_SELF_HOST_MODE=core-local COACH_E2E=1 pnpm exec next dev --hostname localhost -p 3017",
    url: "http://localhost:3017/logo/trainingload-mark.svg", reuseExistingServer: false, timeout: 120_000,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 1000 } } },
    { name: "mobile", use: { ...devices["iPhone 13"], defaultBrowserType: "chromium" } },
  ],
});
