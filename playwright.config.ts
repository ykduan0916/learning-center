import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45000,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3211",
    headless: true,
    channel: "chrome",
    screenshot: "only-on-failure",
    trace: "off",
    actionTimeout: 10000,
  },
  webServer: {
    command: "node scripts/run-test-app.mjs",
    url: "http://127.0.0.1:3211/login",
    reuseExistingServer: false,
    timeout: 60000,
  },
});
