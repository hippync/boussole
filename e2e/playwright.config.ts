import { defineConfig } from "@playwright/test";

/** Which hand does the path, by project: see src/hand.ts. */
const desktop = { viewport: { width: 1280, height: 800 } };

export default defineConfig({
  testDir: ".",
  testMatch: "*.e2e.ts",
  outputDir: "test-results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // A test that passes only the second time has failed.
  retries: 0,
  workers: 3,
  timeout: 90_000,
  // A turn may take almost 5 s.
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    baseURL: process.env.E2E_ADDRESS ?? "http://127.0.0.1:0",
    locale: "fr-CA",
    serviceWorkers: "block",
    actionTimeout: 10_000,
    // Kept after a failure only. The repo is public: the course, the accounts and the database are all invented.
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "touch", use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
    { name: "mouse", use: desktop },
    { name: "keyboard", use: desktop },
    { name: "leak-check", testMatch: "leak-check.e2e.ts", use: desktop },
  ].map((project) => ({ testIgnore: project.testMatch ? [] : "leak-check.e2e.ts", ...project })),
});
