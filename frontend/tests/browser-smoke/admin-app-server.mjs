import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const [appPackageArg, portArg, dataURL, publishableKey, caPath, siteURL, suite] = process.argv.slice(2);
if (!appPackageArg || !portArg || !dataURL || !publishableKey || !caPath || !siteURL) {
  throw new Error("Admin smoke app server requires an app path, port, synthetic URL/key, CA path, and site URL.");
}

const appPackageDir = resolve(appPackageArg);
const port = String(Number(portArg));
// Next production builds load these files in addition to process.env. Refuse
// them rather than risk mixing a local fixture with operator configuration.
for (const name of [".env", ".env.local", ".env.production", ".env.production.local"]) {
  if (existsSync(join(appPackageDir, name))) {
    throw new Error(`Admin smoke requires an isolated checkout without ${name}.`);
  }
}

const env = {
  PATH: process.env.PATH ?? "",
  HOME: process.env.HOME ?? "/tmp",
  SUPABASE_URL: dataURL,
  SUPABASE_PUBLISHABLE_KEY: publishableKey,
  NEXT_PUBLIC_SUPABASE_URL: dataURL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: publishableKey,
  NODE_EXTRA_CA_CERTS: caPath,
  NEXT_TELEMETRY_DISABLED: "1",
  BROWSER_SMOKE_TEST: "true",
  NEXT_PUBLIC_SITE_URL: siteURL,
  PORT: port,
  NODE_ENV: "production",
  NODE_OPTIONS: "--max-old-space-size=1536",
  ...(suite === "public" ? { EPE_PUBLIC_SMOKE: "1", MAINTENANCE_GATE_ENABLED: "false" } : {}),
};
const nextBin = join(appPackageDir, "node_modules/next/dist/bin/next");
let child;
let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    stopping = true;
    child?.kill(signal);
  });
}

function runNext(args) {
  return new Promise((resolve, reject) => {
    child = spawn(process.execPath, [nextBin, ...args], { cwd: appPackageDir, env, stdio: "inherit" });
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

try {
  // A long route sweep on next dev accumulates compiler/HMR state and can
  // restart mid-action. Compile once with ONLY the local synthetic environment,
  // then exercise the actual production action/redirect and rendering paths.
  const buildCode = await runNext(["build", "--webpack"]);
  if (buildCode !== 0 || stopping) process.exitCode = buildCode || 1;
  else process.exitCode = await runNext(["start", "--hostname", "127.0.0.1", "--port", port]);
} catch (error) {
  console.error("Admin smoke Next process failed:", error instanceof Error ? error.message : "unknown");
  process.exitCode = 1;
}
