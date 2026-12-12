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
