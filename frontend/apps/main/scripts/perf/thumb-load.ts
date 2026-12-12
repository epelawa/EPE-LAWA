/// <reference types="node" />
/**
 * Local load test for GET /api/media/thumb, run in-process against the real route handler
 * with the R2 download stubbed by real EPE LAWA photos (no network, never production).
 *
 *   cd frontend/apps/main && node_modules/.bin/tsx scripts/perf/thumb-load.ts <route.ts> <label> [--json out]
 *
 * Part A — every request a CDN miss (worst case), at concurrency 1/10/50/100:
 *   requests/s, latency p50/p95, process CPU ms per request (all threads; sharp encodes on libuv).
 * Part B — a 600-view trace (Zipf over the pictures, as in app lists where a few avatars and
 *   logos repeat) replayed through a CDN model that honours each response's s-maxage:
 *   how many views reach the function, and the CPU they cost.
 *
 * Local CPU is NOT Vercel Active CPU; compare runs on the same machine only.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { compressImageToMaximum, optimizeUploadedImage } from "@epelawa/image-optimizer/optimize";

const [routePath, label = "run"] = process.argv.slice(2);
if (!routePath) throw new Error("usage: thumb-load.ts <route.ts> <label> [--json out]");
process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL = "https://pub-load.r2.dev";
process.env.PERF_LOG = "off";

const root = new URL("../../public/", import.meta.url).pathname;
const isPhoto = (p: string) => statSync(p).isFile() && /\.(jpe?g|webp|png)$/i.test(p);
const photos = [
  join(root, "epe-lagoon-editorial.webp"), join(root, "epe-iberekodo-beach.jpg"), join(root, "epe-through-mangrove.jpg"),
  ...readdirSync(join(root, "home-hero/optimized/webp")).filter((f) => /-1280\.webp$/.test(f)).slice(0, 3).map((f) => join(root, "home-hero/optimized/webp", f)),
].filter(isPhoto);

// Stored pictures by key, shaped like production (covers, compressed copies, avatars, logos).
const objects = new Map<string, { bytes: Buffer; type: string }>();
let n = 0;
for (const path of photos) {
  const raw = readFileSync(path);
  const up = await optimizeUploadedImage(new Uint8Array(raw), path.endsWith(".webp") ? "image/webp" : "image/jpeg").catch(() => null);
  const cover = up ? Buffer.from(up.bytes) : raw;
  objects.set(`news/cover-${n}.webp`, { bytes: cover, type: "image/webp" });
  const avatar = await compressImageToMaximum(cover, { maxSide: 512, quality: 70, effort: 4 });
  if (avatar) objects.set(`avatars/a512-${n}.webp`, { bytes: Buffer.from(avatar.bytes), type: "image/webp" });
  const tiny = await compressImageToMaximum(cover, { maxSide: 256 });
  if (tiny) objects.set(`avatars/a256-${n}.webp`, { bytes: Buffer.from(tiny.bytes), type: "image/webp" });
  n++;
}
for (const [i, file] of ["brand-logo.png", "brand-mark-128.webp"].entries()) {
  const path = join(root, file);
  if (isPhoto(path)) objects.set(`stores/logo-${i}.${file.split(".").pop()}`, { bytes: readFileSync(path), type: file.endsWith(".png") ? "image/png" : "image/webp" });
}
const keys = [...objects.keys()];
const urlFor = (key: string) => {
  const small = key.startsWith("avatars/") || key.startsWith("stores/");
  return `https://epelawa.com/api/media/thumb?key=${encodeURIComponent(key)}&w=${small ? 320 : 720}${small ? "&q=70" : ""}`;
};

globalThis.fetch = (async (input: string | URL | Request) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  const object = objects.get(decodeURIComponent(url.pathname.slice(1)));
  if (!object) return new Response("missing", { status: 404 });
  return new Response(new Uint8Array(object.bytes), { headers: { "content-type": object.type, "content-length": String(object.bytes.length) } });
}) as typeof fetch;

const { GET } = (await import(pathToFileURL(resolve(routePath)).href)) as { GET: (r: Request) => Promise<Response> };

async function timed(url: string) {
  const t0 = performance.now();
  const response = await GET(new Request(url));
  await response.arrayBuffer();
  return { ms: performance.now() - t0, response };
}
const pct = (values: number[], p: number) => { const s = [...values].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };

await timed(urlFor(keys[0])); // warm sharp and the module
const partA: Record<string, unknown>[] = [];
for (const concurrency of [1, 10, 50, 100]) {
  const total = Math.max(40, concurrency * 2);
  const latencies: number[] = [];
  let next = 0;
  let statusOk = 0;
  const cpu0 = process.cpuUsage();
  const t0 = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < total) {
      const key = keys[next++ % keys.length];
      const { ms, response } = await timed(urlFor(key));
      latencies.push(ms);
      if (response.status === 200 || response.status === 302) statusOk++;
    }
  }));
  const wall = performance.now() - t0;
  const cpu = process.cpuUsage(cpu0);
  partA.push({ concurrency, requests: total, ok: statusOk, rps: +(total / (wall / 1000)).toFixed(1), p50: +pct(latencies, 50).toFixed(0), p95: +pct(latencies, 95).toFixed(0), cpuMsPerRequest: +((cpu.user + cpu.system) / 1000 / total).toFixed(1) });
}

// Part B: trace through a CDN model.
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const weights = keys.map((_, i) => 1 / (i + 1));
const wsum = weights.reduce((a, b) => a + b, 0);
const pick = () => { let r = rand() * wsum; for (let i = 0; i < keys.length; i++) { r -= weights[i]; if (r <= 0) return keys[i]; } return keys[keys.length - 1]; };
const cdn = new Map<string, number>(); // url -> expires (virtual seconds)
let functionRuns = 0;
let fallbackRuns = 0;
const views = 600;
const cpuB0 = process.cpuUsage();
for (let i = 0; i < views; i++) {
  const now = i * 6; // one view every 6 virtual seconds = one hour of browsing
  const url = urlFor(pick());
  if ((cdn.get(url) ?? -1) > now) continue;
  functionRuns++;
  const { response } = await timed(url);
  if (response.status === 302) fallbackRuns++;
  const smax = /s-maxage=(\d+)/.exec(response.headers.get("cache-control") ?? "");
  if (smax) cdn.set(url, now + Number(smax[1]));
}
const cpuB = process.cpuUsage(cpuB0);
const partB = { views, distinctUrls: new Set(keys.map(urlFor)).size, functionRuns, fallbackRuns, cpuMsTotal: +((cpuB.user + cpuB.system) / 1000).toFixed(0) };

console.log(`[${label}] ${objects.size} stored pictures; node ${process.version}`);
console.log("Part A (all CDN misses)");
console.table(partA);
console.log("Part B (600 views through a CDN model)");
console.table([partB]);
const out = process.argv.indexOf("--json");
if (out > 0) writeFileSync(process.argv[out + 1], JSON.stringify({ label, pictures: objects.size, partA, partB }, null, 2));
