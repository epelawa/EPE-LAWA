import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { Agent, request as httpsRequest } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const serverScript = fileURLToPath(new URL("./browser-smoke/admin-app-server.mjs", import.meta.url));
const proxyScript = fileURLToPath(new URL("./browser-smoke/admin-app-proxy.mjs", import.meta.url));

function launch(t, script, args, env = {}) {
  const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (data) => { output += data; });
  child.stderr.on("data", (data) => { output += data; });
  const exited = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    await exited;
  });
  return {
    child, exited, output: () => output,
    ready: (marker) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Fixture did not become ready: ${output}`)), 8_000);
      const inspect = () => { if (output.includes(marker)) { clearTimeout(timer); child.stdout.off("data", inspect); resolve(); } };
      child.stdout.on("data", inspect);
      exited.then(() => { clearTimeout(timer); if (!output.includes(marker)) reject(new Error(`Fixture exited before ready: ${output}`)); });
      inspect();
    }),
  };
}

function directory(t) {
  const path = mkdtempSync(join(tmpdir(), "epelawa-admin-harness-"));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

function fakeNext(t, { buildCode = 0, startCode = null, envFile = null, suite = undefined } = {}) {
  const path = directory(t);
  const bin = join(path, "node_modules/next/dist/bin");
  mkdirSync(bin, { recursive: true });
  const log = join(path, "calls.jsonl");
  writeFileSync(join(bin, "next"), `
    const fs = require("node:fs");
    const args = process.argv.slice(2);
    fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({args, env: {
      mode: process.env.NODE_ENV, url: process.env.SUPABASE_URL,
      key: process.env.SUPABASE_PUBLISHABLE_KEY, site: process.env.NEXT_PUBLIC_SITE_URL,
      publicSmoke: process.env.EPE_PUBLIC_SMOKE,
      privileged: process.env.SUPABASE_SERVICE_ROLE_KEY, other: process.env.HARNESS_INHERITED_VALUE,
    }}) + "\\n");
    if (args[0] === "build") process.exit(${buildCode});
    ${startCode === null ? 'process.on("SIGTERM", () => process.exit(0)); console.log("FAKE_NEXT_READY"); setInterval(() => {}, 1000);' : `process.exit(${startCode});`}
  `);
  if (envFile) writeFileSync(join(path, envFile), "SYNTHETIC_TEST_FILE=1\n");
  const proc = launch(t, serverScript, [path, "3101", "https://127.0.0.1:5443", "sb_publishable_local-admin-dashboard-only", join(path, "absent-cert.pem"), "https://localhost:3102", ...(suite ? [suite] : [])], {
    SUPABASE_SERVICE_ROLE_KEY: "synthetic-must-not-inherit",
    HARNESS_INHERITED_VALUE: "synthetic-must-not-inherit",
  });
  return { ...proc, calls: () => {
    try { return readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)); }
    catch (error) { if (error.code === "ENOENT") return []; throw error; }
  } };
}

test("admin harness builds before start, isolates environment and forwards shutdown", { timeout: 15_000 }, async (t) => {
  const run = fakeNext(t);
  await run.ready("FAKE_NEXT_READY");
  const calls = run.calls();
  assert.deepEqual(calls.map((call) => call.args), [["build", "--webpack"], ["start", "--hostname", "127.0.0.1", "--port", "3101"]]);
  for (const call of calls) assert.deepEqual(call.env, {
    mode: "production", url: "https://127.0.0.1:5443", key: "sb_publishable_local-admin-dashboard-only", site: "https://localhost:3102",
  });
  run.child.kill("SIGTERM");
  assert.deepEqual(await run.exited, { code: 0, signal: null });
});

test("admin harness never serves a failed build and preserves its exit code", { timeout: 15_000 }, async (t) => {
  const run = fakeNext(t, { buildCode: 7 });
  assert.deepEqual(await run.exited, { code: 7, signal: null });
  assert.deepEqual(run.calls().map((call) => call.args[0]), ["build"]);
});

test("admin harness preserves a production server failure", { timeout: 15_000 }, async (t) => {
  const run = fakeNext(t, { startCode: 9 });
  assert.deepEqual(await run.exited, { code: 9, signal: null });
  assert.deepEqual(run.calls().map((call) => call.args[0]), ["build", "start"]);
});

for (const name of [".env", ".env.local", ".env.production", ".env.production.local"]) {
  test(`admin harness refuses operator configuration ${name}`, { timeout: 15_000 }, async (t) => {
    const run = fakeNext(t, { envFile: name });
    assert.equal((await run.exited).code, 1);
    assert.match(run.output(), /requires an isolated checkout/);
    assert.deepEqual(run.calls(), []);
  });
}

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

function proxyRequest(port, method, agent) {
  return new Promise((resolve, reject) => {
    const request = httpsRequest({ hostname: "127.0.0.1", port, method, path: "/admin/example", agent, timeout: 2_000 }, (response) => {
      let body = "";
      response.on("data", (chunk) => { body += chunk; });
      response.on("end", () => resolve({ status: response.statusCode, body }));
    });
    request.on("timeout", () => request.destroy(new Error("Local proxy timed out")));
    request.on("error", reject);
    request.end(method === "POST" ? "synthetic-action" : undefined);
  });
}

test("admin proxy fails upstream resets without replaying GET or POST", { timeout: 20_000 }, async (t) => {
  const path = directory(t);
  const key = join(path, "key.pem");
  const cert = join(path, "cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-keyout", key, "-out", cert, "-subj", "/CN=localhost", "-addext", "subjectAltName=IP:127.0.0.1,DNS:localhost"], { stdio: "ignore" });
  const counts = { GET: 0, POST: 0 };
  const upstream = createServer((request) => { counts[request.method] += 1; request.socket.destroy(); });
  const upstreamPort = await listen(upstream);
  t.after(() => new Promise((resolve) => upstream.close(resolve)));
  // Port zero lets the OS choose, avoiding free-port reservation races.
  const proxy = launch(t, proxyScript, [String(upstreamPort), "0", key, cert]);
  await proxy.ready("Local HTTPS Admin proxy ready");
  const port = Number(proxy.output().match(/127\.0\.0\.1:(\d+)/)?.[1]);
  assert.ok(port > 0);
  // Without the exact local CA, normal TLS validation must reject this server.
  await assert.rejects(proxyRequest(port, "GET"), /self.signed|certificate/i);
  assert.deepEqual(counts, { GET: 0, POST: 0 });
  // Scope fixture trust to a private TLS agent. No file contents are request data.
  const trustedAgent = new Agent({ ca: readFileSync(cert) });
  t.after(() => trustedAgent.destroy());
  for (const method of ["GET", "POST"]) {
    const response = await proxyRequest(port, method, trustedAgent);
    assert.equal(response.status, 502);
    assert.match(response.body, /upstream is unavailable/);
  }
  assert.deepEqual(counts, { GET: 1, POST: 1 });
});


test("public production runner enables fixture isolation without inheriting operator environment", { timeout: 15_000 }, async (t) => {
  const run = fakeNext(t, { suite: "public" });
  await run.ready("FAKE_NEXT_READY");
  assert.deepEqual(run.calls().map((call) => call.args[0]), ["build", "start"]);
  for (const call of run.calls()) {
    assert.equal(call.env.publicSmoke, "1");
    assert.equal(call.env.privileged, undefined);
    assert.equal(call.env.other, undefined);
  }
});

test("public smoke cache refuses non-fixture targets and never retains prior fixture results", async () => {
  const { default: Cache } = await import("./browser-smoke/no-store-cache.cjs");
  const priorFlag = process.env.EPE_PUBLIC_SMOKE;
  const priorURL = process.env.NEXT_PUBLIC_SUPABASE_URL;
  try {
    delete process.env.EPE_PUBLIC_SMOKE;
    assert.throws(() => new Cache(), /isolated TLS fixture/);
    process.env.EPE_PUBLIC_SMOKE = "1";
    for (const url of ["https://example.invalid", "http://localhost:54322", "https://localhost:54321", "https://localhost:54322/other"]) {
      process.env.NEXT_PUBLIC_SUPABASE_URL = url;
      assert.throws(() => new Cache(), /isolated TLS fixture/);
    }
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://localhost:54322";
    const cache = new Cache();
    await cache.set("opaque-fixture-key", { value: "prior-mode" });
    assert.equal(await cache.get("opaque-fixture-key"), null);
    await cache.revalidateTag("fixture");
    cache.resetRequestCache();
  } finally {
    if (priorFlag === undefined) delete process.env.EPE_PUBLIC_SMOKE; else process.env.EPE_PUBLIC_SMOKE = priorFlag;
    if (priorURL === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL; else process.env.NEXT_PUBLIC_SUPABASE_URL = priorURL;
  }
});
