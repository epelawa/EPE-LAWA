import { defineConfig } from "@playwright/test";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";

const port = 3100;
const fixturePort = 54321;
const tlsPort = 54322;
const baseURL = process.env.SMOKE_BASE_URL ?? `http://127.0.0.1:${port}`;
const certDir = mkdtempSync(join(tmpdir(), "epe-public-smoke-"));
const keyPath = join(certDir, "key.pem");
const certPath = join(certDir, "cert.pem");
execFileSync("openssl", [
  "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
  "-keyout", keyPath, "-out", certPath, "-subj", "/CN=localhost",
  "-addext", "subjectAltName=DNS:localhost",
], { stdio: "ignore" });
const fixtureURL = `http://localhost:${fixturePort}`;
const appDir = resolve(process.env.SMOKE_APP_DIR ?? process.cwd());
const appPackageDir = resolve(appDir, "frontend/apps/main");
const syntheticKey = "browser-smoke-placeholder-not-a-secret";

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

const appCommand = [
  shellQuote(process.execPath),
  shellQuote(resolve(process.cwd(), "frontend/tests/browser-smoke/admin-app-server.mjs")),
  shellQuote(appPackageDir),
  String(port),
  shellQuote(`https://localhost:${tlsPort}`),
  shellQuote(syntheticKey), shellQuote(certPath), shellQuote(baseURL), "public",
].join(" ");

const fixtureCommand = [
  shellQuote(process.execPath),
  shellQuote(resolve(process.cwd(), "frontend/tests/browser-smoke/supabase-stub.mjs")),
  String(fixturePort),
  String(tlsPort),
  shellQuote(keyPath),
  shellQuote(certPath),
].join(" ");

export default defineConfig({
  testDir: "./frontend/tests/browser-smoke",
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  // In CI each failure is also posted as an annotation on the pull request.
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    browserName: "chromium",
    headless: true,
    ignoreHTTPSErrors: true,
    launchOptions: process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH, args: ["--no-sandbox"] }
      : undefined,
    viewport: { width: 1280, height: 900 },
    actionTimeout: 10_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: fixtureCommand,
      url: `${fixtureURL}/__smoke__/health`,
      reuseExistingServer: false,
      timeout: 10_000,
    },
    {
      command: appCommand,
      url: baseURL,
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ],
});
