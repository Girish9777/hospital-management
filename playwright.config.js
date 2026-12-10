const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 120000,
  expect: { timeout: 10000 },
  reporter: "list",
  use: {
    trace: "retain-on-failure",
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  },
  projects: [
    {
      name: "desktop-build",
      use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:3101" },
    },
    {
      name: "mobile-build",
      use: {
        ...devices["iPhone 13"],
        defaultBrowserType: "chromium",
        baseURL: "http://127.0.0.1:3101",
      },
    },
    {
      name: "tablet-build",
      use: { ...devices["iPad Mini"], defaultBrowserType: "chromium", baseURL: "http://127.0.0.1:3101" },
    },
    {
      name: "desktop-vite",
      use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:5174" },
    },
  ],
  webServer: [
    {
      command: "node scripts/e2e-server.js",
      url: "http://127.0.0.1:3101/api/health",
      timeout: 120000,
      reuseExistingServer: false,
    },
    {
      command: "npm run dev -- --port 5174",
      url: "http://127.0.0.1:5174",
      env: {
        API_PROXY_TARGET: "http://127.0.0.1:3101",
        VITE_API_BASE_URL: "/api",
      },
      timeout: 60000,
      reuseExistingServer: false,
    },
  ],
});
