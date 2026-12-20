// End-to-end tests that run against demo mode: the real app with fixture data and no backend.
// They catch layout and interaction regressions without a deployment. Run: npm run test:demo
import { defineConfig, devices } from "@playwright/test";

const PORT = process.env.DEMO_PORT ?? "5190";

export default defineConfig({
  testDir: "./e2e-demo",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 2,
  expect: { timeout: 15000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  timeout: 60000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npm run demo:build && npx vite preview --config demo/vite.config.ts --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/demo/index.html`,
    reuseExistingServer: !process.env.CI,
    timeout: 180000, // includes the build
  },
});
