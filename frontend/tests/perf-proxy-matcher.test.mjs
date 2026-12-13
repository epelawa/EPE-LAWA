// Performance task: which requests run the proxy. On Vercel the proxy runs before the CDN cache,
// so every matched request is a billed function call even when the CDN holds the answer.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(new URL("../apps/main/package.json", import.meta.url));
// This Next version still exports the matcher check under its pre-"proxy" name.
const { unstable_doesMiddlewareMatch: doesProxyMatch } = require("next/experimental/testing/server");
const source = readFileSync(new URL("../apps/main/proxy.ts", import.meta.url), "utf8");
const matcher = JSON.parse(/matcher: (\[.*\]),/.exec(source)[1]);
const config = { matcher };
const runs = (url) => doesProxyMatch({ config, nextConfig: {}, url });

test("CDN-cached public images and JSON polls skip the proxy", () => {
  for (const url of [
    "/api/media/thumb?key=avatars%2Fa.webp&w=320&q=70",
    "/api/live/now",
    "/api/live/now?b=179000000",
    "/api/live/home",
    "/news/some-story-slug/cover",
    "/_next/static/chunks/app.js",
    "/brand-logo.webp",
    "/fonts/inter.woff2",
  ]) assert.equal(runs(url), false, url);
});

test("pages, private and write APIs, feeds and the maintenance-gated routes still run it", () => {
  for (const url of [
    "/",
    "/news",
    "/news/some-story-slug",
    "/news/some-story-slug/cover/extra",
    "/admin/dashboard",
    "/login",
    "/dashboard",
    "/api/live/presence",
    "/api/live/queues",
    "/api/live/sweep",
    "/api/live/nowhere",
    "/api/media/thumbnail",
    "/api/search?q=epe",
    "/api/analytics/visit",
    "/api/news/view",
    "/api/notifications/subscribe",
    "/api/mobile/comments",
    "/feed.xml",
    "/robots.txt",
    "/sitemap.xml",
    "/llms.txt",
    "/api/events/calendar.ics",
    "/.well-known/assetlinks.json",
  ]) assert.equal(runs(url), true, url);
});

test("each skipped route is GET-only and sets its own cache policy", () => {
  for (const file of ["app/api/media/thumb/route.ts", "app/news/[slug]/cover/route.ts", "app/api/live/now/route.ts", "app/api/live/home/route.ts"]) {
    const route = readFileSync(new URL(`../apps/main/${file}`, import.meta.url), "utf8");
    assert.deepEqual([...route.matchAll(/export (?:async )?function ([A-Z]+)/g)].map((m) => m[1]), ["GET"], file);
    assert.match(route, /s-maxage=|THUMB_CACHE/, file);
  }
});

test("the skip list cannot be stretched to admin, private or look-alike paths", () => {
  for (const path of ["/admin/news/x/cover", "/admin/api/media/thumb", "/x/api/live/now", "/api/media/thumb/", "/api/live/home/x", "/news/a/b/cover", "/api/mobile/admin"]) {
    assert.equal(runs(path), true, `${path} must still run the proxy`);
  }
});

test("maintenance on: private APIs, writes and pages stay gated; admin and the app pass; skipped routes are public reads only", async () => {
  const saved = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_ANON_KEY, gate: process.env.MAINTENANCE_GATE_ENABLED };
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://db.example.test";
  process.env.SUPABASE_ANON_KEY = "test-anon-placeholder";
  delete process.env.MAINTENANCE_GATE_ENABLED;
  const { proxy } = await import("../apps/main/proxy.ts");
  const { resetMaintenanceStateCache } = await import("../apps/main/lib/maintenance.ts");
  const { NextRequest } = require("next/server");
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).endsWith("/rest/v1/rpc/maintenance_status") ? Response.json(true) : new Response(null, { status: 500 });
  resetMaintenanceStateCache();
  const run = (path, init = {}) => proxy(new NextRequest(`https://epelawa.com${path}`, init));
  try {
    for (const [path, init] of [["/api/news/view", { method: "POST", headers: { origin: "https://epelawa.com", host: "epelawa.com" } }], ["/api/search?q=epe", {}], ["/api/live/presence", {}], ["/api/mobile/comments", {}]]) {
      const response = await run(path, init);
      assert.equal(response.status, 503, path);
      assert.match(response.headers.get("cache-control"), /no-store/, path);
    }
    const page = await run("/dashboard");
    assert.equal(page.status, 503);
    assert.match(page.headers.get("content-type"), /text\/html/);
    // Admin keeps working (its own session checks apply), and so does the Android app.
    assert.equal((await run("/admin/dashboard")).headers.get("x-middleware-next"), "1");
    assert.equal((await run("/api/mobile/comments", { headers: { "x-epelawa-app": "mobile" } })).headers.get("x-middleware-next"), "1");
    // Cross-site writes are refused before anything else.
    assert.equal((await run("/api/news/view", { method: "POST", headers: { origin: "https://evil.example", host: "epelawa.com" } })).status, 403);
  } finally {
    globalThis.fetch = realFetch;
    resetMaintenanceStateCache();
    for (const [name, value] of [["NEXT_PUBLIC_SUPABASE_URL", saved.url], ["SUPABASE_ANON_KEY", saved.key], ["MAINTENANCE_GATE_ENABLED", saved.gate]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
  // The four routes that skip the proxy (and so the gate) export GET only and read public data
  // with the anon key: during maintenance they serve what the app already receives.
  for (const file of ["app/api/media/thumb/route.ts", "app/api/live/now/route.ts", "app/api/live/home/route.ts", "app/news/[slug]/cover/route.ts"]) {
    const source = readFileSync(new URL(`../apps/main/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /export (async )?function (POST|PUT|PATCH|DELETE)\b/, file);
    assert.doesNotMatch(source, /formAdminClient|SERVICE_ROLE|service_role|cookies\(\)|createStaffClient|auth\.getUser/, file);
  }
});
