// Performance task: the thumbnail resizer (GET /api/media/thumb) — every answer is CDN-cacheable,
// the encoder uses the cheaper effort, and the timing line carries no keys, URLs or personal data.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(new URL("../packages/image-optimizer/package.json", import.meta.url));
const sharp = require("sharp");
const BASE = "https://pub-test.r2.dev";
process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL = BASE;
const { GET } = await import("../apps/main/app/api/media/thumb/route.ts");
const { THUMB_CACHE, ORIGINAL_REDIRECT_CACHE, TRANSIENT_REDIRECT_CACHE } = await import("../apps/main/lib/thumb-cache.ts");
const { perfLine, correlationId } = await import("../apps/main/lib/perf-log.ts");
const { THUMBNAIL_WEBP_EFFORT, MAXIMUM_COMPRESSION_EFFORT } = await import("../packages/image-optimizer/src/optimize.ts");

const bigPhoto = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: { r: 40, g: 90, b: 160 } } })
  .composite([{ input: Buffer.from(`<svg width="1600" height="1000"><circle cx="800" cy="500" r="400" fill="#f1c40f"/><rect x="100" y="100" width="300" height="700" fill="#e74c3c"/></svg>`) }])
  .jpeg({ quality: 92 }).toBuffer();
const tinyWebp = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 200, g: 10, b: 10 } } }).webp({ quality: 30 }).toBuffer();

function withUpstream(response, run) {
  const real = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url) => { seen.push(String(url)); return typeof response === "function" ? response() : response; };
  return Promise.resolve(run(seen)).finally(() => { globalThis.fetch = real; });
}
const image = (bytes, type = "image/jpeg", status = 200) => new Response(bytes, { status, headers: { "content-type": type, "content-length": String(bytes.length) } });
const call = (query, headers = {}) => GET(new Request(`https://epelawa.com/api/media/thumb?${query}`, { headers }));

function captureLogs(run) {
  const lines = [];
  const real = console.info;
  console.info = (line) => lines.push(String(line));
  return Promise.resolve(run(lines)).finally(() => { console.info = real; });
}

test("a resized picture is WebP with the 30-day CDN cache, encoded at the thumbnail effort", async () => {
  await withUpstream(image(bigPhoto), async (seen) => {
    const response = await call("key=stores%2Flogo.jpg&w=320&q=70");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/webp");
    assert.equal(response.headers.get("cache-control"), THUMB_CACHE);
    assert.match(THUMB_CACHE, /s-maxage=2592000/);
    assert.equal(seen[0], `${BASE}/stores/logo.jpg`, "only our own R2 object is fetched");
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    assert.equal(meta.width, 320);
  });
  assert.equal(THUMBNAIL_WEBP_EFFORT, 4);
  assert.equal(MAXIMUM_COMPRESSION_EFFORT, 6, "the one-off storage desk compression keeps the slowest, smallest setting");
});

test("when the original is already smaller, the redirect is cached like a resized answer (no repeat resize per view)", async () => {
  await withUpstream(image(tinyWebp, "image/webp"), async () => {
    const response = await call("key=avatars%2Fa.webp&w=320&q=70");
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), `${BASE}/avatars/a.webp`);
    assert.equal(response.headers.get("cache-control"), ORIGINAL_REDIRECT_CACHE);
    assert.match(ORIGINAL_REDIRECT_CACHE, /^public, .*s-maxage=604800/);
  });
});

test("SVG/GIF, missing objects and undecodable bytes redirect with the long cache; upstream errors with one minute", async () => {
  await withUpstream(image(Buffer.from("<svg/>"), "image/svg+xml"), async () => {
    assert.equal((await call("key=a.svg&w=320")).headers.get("cache-control"), ORIGINAL_REDIRECT_CACHE);
  });
  await withUpstream(new Response("gone", { status: 404 }), async () => {
    assert.equal((await call("key=a.jpg&w=320")).headers.get("cache-control"), ORIGINAL_REDIRECT_CACHE);
  });
  await withUpstream(image(Buffer.alloc(500, 7), "image/jpeg"), async () => {
    assert.equal((await call("key=a.jpg&w=480")).headers.get("cache-control"), ORIGINAL_REDIRECT_CACHE);
  });
  await withUpstream(new Response("busy", { status: 503 }), async () => {
    const response = await call("key=a.jpg&w=720");
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("cache-control"), TRANSIENT_REDIRECT_CACHE);
  });
  await withUpstream(() => { throw new Error("timeout"); }, async () => {
    assert.equal((await call("key=a.jpg&w=720")).headers.get("cache-control"), TRANSIENT_REDIRECT_CACHE);
  });
});

test("bad requests are refused without fetching anything (never an open proxy)", async () => {
  await withUpstream(image(bigPhoto), async (seen) => {
    assert.equal((await call("key=a.jpg&w=999")).status, 400);
    assert.equal((await call("key=a.jpg&w=320&q=90")).status, 400);
    assert.equal((await call(`key=${encodeURIComponent("https://evil.example/x.jpg")}&w=320`)).status, 400);
    assert.equal((await call("key=..%2Fsecret&w=320")).status, 400);
    assert.equal(seen.length, 0);
  });
});

test("other spellings of the same request are refused, so the CDN cannot be filled with copies of one resize", async () => {
  const { thumbQueryProblem } = await import("../apps/main/lib/thumb-cache.ts");
  await withUpstream(image(bigPhoto), async (seen) => {
    for (const query of [
      "key=a.jpg&w=320&x=1", // cache-busting extra parameter
      "key=a.jpg&w=320&", // empty segment
      "key=a.jpg&w=320&w=480", // duplicate
      "key=a.jpg&key=b.jpg&w=320",
      "key=a.jpg&w=0x140", // Number("0x140") === 320
      "key=a.jpg&w=3.2e2",
      "key=a.jpg&w=+320",
      "key=a.jpg&w=320.0",
      "key=a.jpg&w=320&q=70.0",
      "key=%61.jpg&w=320", // re-encoded unreserved character
      "key=a%2Ejpg&w=320",
      "key=&w=320",
      "w=320",
      "key=a.jpg",
    ]) {
      const response = await call(query);
      assert.equal(response.status, 400, query);
      assert.equal(response.headers.get("cache-control"), "public, max-age=3600", query);
    }
    assert.equal(seen.length, 0);
  });
  assert.equal(thumbQueryProblem(""), "shape");
  assert.equal(thumbQueryProblem("?key=a.jpg&w=320"), null);
});

test("every real caller's thumbnail URL still passes (Android app, storage desk)", async () => {
  const { thumbQueryProblem } = await import("../apps/main/lib/thumb-cache.ts");
  const { thumbUrl } = await import("../apps/mobile/src/features/data/images-core.ts");
  const keys = ["media/covers/2026-11/3f2a-lagoon.webp", "media/store/ab12cd34/9e1f-Product Photo (1).jpg", "avatars/user_1/~me!.png", "media/business/photos/Àdúgbò-ẹ̀pẹ́.jpeg"];
  for (const key of keys) {
    const original = `${BASE}/${key.split("/").map(encodeURIComponent).join("/")}`;
    for (const width of [320, 480, 720]) {
      for (const [saver, always] of [[true, false], [false, true], [true, true]]) {
        const url = new URL(thumbUrl(original, width, saver, BASE, "https://epelawa.com", always));
        assert.equal(url.pathname, "/api/media/thumb");
        assert.equal(thumbQueryProblem(url.search), null, url.search);
        assert.equal(url.searchParams.get("key"), key);
      }
    }
    // apps/admin/app/(protected)/storage/page.tsx
    assert.equal(thumbQueryProblem(`?key=${encodeURIComponent(key)}&w=320`), null, key);
    // Explicit default quality stays accepted for older app builds.
    assert.equal(thumbQueryProblem(`?key=${encodeURIComponent(key)}&w=480&q=45`), null, key);
  }
  await withUpstream(image(bigPhoto), async () => {
    const response = await call(new URL(thumbUrl(`${BASE}/media/store/ab12cd34/9e1f-Product%20Photo%20(1).jpg`, 320, false, BASE, "https://epelawa.com", true)).search.slice(1));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "image/webp");
  });
});

test("timing lines are privacy-safe: route, op, duration, outcome, Vercel request id — never the key or URL", async () => {
  await captureLogs(async (lines) => {
    await withUpstream(image(bigPhoto), () => call("key=members%2Fprivate-name.jpg&w=320&q=70", { "x-vercel-id": "cdg1::abcd-1700000000000-0123456789ab" }));
    const line = lines.find((l) => l.startsWith('{"perf":1'));
    assert.ok(line, "one perf line per resize");
    const entry = JSON.parse(line);
    assert.deepEqual(Object.keys(entry).sort(), ["cache", "category", "cid", "ms", "op", "outcome", "perf", "route"]);
    assert.equal(entry.route, "/api/media/thumb");
    assert.equal(entry.outcome, "ok");
    assert.equal(entry.cid, "cdg1::abcd-1700000000000-0123456789ab");
    assert.doesNotMatch(line, /private-name|members|r2\.dev|key=/);
  });
  assert.equal(perfLine({ route: "/x", op: "has space", ms: 1, outcome: "ok" }), null, "free text is never logged");
  assert.equal(JSON.parse(perfLine({ route: "/x", op: "y", ms: 3.6, outcome: "error", category: "user@example.com" })).category, undefined);
  assert.equal(correlationId(new Headers({ "x-vercel-id": "<script>" })), null);
});

test("the route source keeps the documented guarantees", () => {
  const route = readFileSync(new URL("../apps/main/app/api/media/thumb/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(route, /Response\.redirect\(/, "every redirect states its cache lifetime");
  assert.match(route, /publicMediaUrl\(key\)/);
});
