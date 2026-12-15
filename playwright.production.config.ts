import { defineConfig } from "@playwright/test";

/**
 * Read-only audit against the production site (https://epelawa.com by default).
 *
 * Every check is a GET that a visitor could make: no sign-ins, no form
 * submissions, no writes of any kind. It exists so problems are found before
 * testers see them, not after. Point it elsewhere with PROD_BASE_URL.
 */
const baseURL = process.env.PROD_BASE_URL ?? "https://epelawa.com";

export default defineConfig({
  testDir: "./frontend/tests/production",
  testMatch: "*.spec.ts",
  fullyParallel: true,
  workers: process.env.CI ? 4 : 3,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    browserName: "chromium",
    headless: true,
    launchOptions: process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] }
      : undefined,
    viewport: { width: 1440, height: 900 },
    actionTimeout: 15_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
