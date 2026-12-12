/// <reference types="node" />
/**
 * Local CPU benchmark for GET /api/media/thumb (the resizer the Android app uses for every
 * avatar, list thumbnail and product tile, and Data Saver uses for covers).
 *
 * It measures, on real EPE LAWA photos from public/, the exact work the route does on a CDN
 * miss: decode, resize, WebP encode. It reports per-call CPU time for encoder effort 6
 * (before) and 4 (after), the output bytes, and how often the result is not smaller than
 * the stored picture — the case where the route falls back to a redirect, which before this
 * change carried no Cache-Control header, so the CDN could not keep it and every view
 * repeated the whole resize.
 *
 * Local CPU time is NOT Vercel Active CPU; it is a relative measure on one machine.
 *
 *   cd frontend/apps/main && node_modules/.bin/tsx scripts/perf/thumb-bench.ts [--json out.json]
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compressImageToMaximum, optimizeUploadedImage, MAXIMUM_COMPRESSION_SIDE, MAXIMUM_COMPRESSION_SMALL_SIDE } from "@epelawa/image-optimizer/optimize";

const root = new URL("../../public/", import.meta.url).pathname;
const photo = (path: string) => statSync(path).isFile() && /\.(jpe?g|webp|png)$/i.test(path);
const raws = [
  ...readdirSync(join(root, "hero")).map((f) => join(root, "hero", f)),
  join(root, "epe-lagoon-editorial.webp"),
  join(root, "epe-iberekodo-beach.jpg"),
  join(root, "epe-through-mangrove.jpg"),
  ...["hero/optimized/webp", "home-hero/optimized/webp"].flatMap((dir) => {
    try { return readdirSync(join(root, dir)).filter((f) => /-1280\.webp$/.test(f)).slice(0, 4).map((f) => join(root, dir, f)); } catch { return []; }
  }),
].filter(photo);
const logos = [join(root, "brand-logo.png"), join(root, "brand-mark-128.webp")].filter(photo);

type Stored = { name: string; kind: string; bytes: Buffer };
const corpus: Stored[] = [];
for (const path of raws) {
  const raw = readFileSync(path);
  const name = path.replace(root, "");
  // 1) As the upload pipeline stores a cover (<= 2048 px, <= 900 KB).
  const uploaded = await optimizeUploadedImage(new Uint8Array(raw), path.endsWith(".webp") ? "image/webp" : "image/jpeg").catch(() => null);
  const cover = uploaded ? Buffer.from(uploaded.bytes) : raw;
  corpus.push({ name, kind: "upload", bytes: cover });
  // 2) After the storage desk's "Compress everything" (production: 20 objects, median 13 KB).
  const big = await compressImageToMaximum(cover, { maxSide: MAXIMUM_COMPRESSION_SIDE });
  if (big) corpus.push({ name, kind: "compressed-1600", bytes: Buffer.from(big.bytes) });
  const small = await compressImageToMaximum(cover, { maxSide: MAXIMUM_COMPRESSION_SMALL_SIDE });
  if (small) corpus.push({ name, kind: "compressed-1024", bytes: Buffer.from(small.bytes) });
  // 3) An avatar-sized upload (512 px), the commonest picture in app lists.
  const avatar = await compressImageToMaximum(cover, { maxSide: 512, quality: 70, effort: 4 });
  if (avatar) corpus.push({ name, kind: "avatar-512", bytes: Buffer.from(avatar.bytes) });
}

// 4) Small pictures like most of production's compressed objects (median 13 KB): a 256 px
// avatar compressed by the storage desk, and the brand logos (flat graphics).
for (const item of corpus.filter((c) => c.kind === "upload")) {
  const tiny = await compressImageToMaximum(item.bytes, { maxSide: 256 });
  if (tiny) corpus.push({ name: item.name, kind: "avatar-256", bytes: Buffer.from(tiny.bytes) });
}
for (const path of logos) corpus.push({ name: path.replace(root, ""), kind: "logo", bytes: readFileSync(path) });

/** process.cpuUsage covers every thread of this process (sharp encodes on libuv threads). */
async function cpuOf<T>(work: () => Promise<T>): Promise<{ value: T; cpuMs: number; wallMs: number }> {
  const start = process.cpuUsage();
  const t0 = performance.now();
  const value = await work();
  const used = process.cpuUsage(start);
  return { value, cpuMs: (used.user + used.system) / 1000, wallMs: performance.now() - t0 };
}

const variants = [
  { w: 320, q: 70 }, // app avatars / list thumbnails / product tiles (always)
  { w: 480, q: 70 },
  { w: 720, q: 45 }, // Data Saver covers
] as const;
const REPEAT = 3;

type Row = { kind: string; w: number; q: number; effort: number; calls: number; cpuMs: number; wallMs: number; outBytes: number; inBytes: number; notSmaller: number };
const rows: Row[] = [];
// Warm sharp/libvips once so the first measured call is not a cold start.
await compressImageToMaximum(corpus[0].bytes, { maxSide: 320, quality: 70, effort: 4 });
for (const effort of [6, 4]) {
  for (const v of variants) {
    for (const kind of [...new Set(corpus.map((c) => c.kind))]) {
      const row: Row = { kind, w: v.w, q: v.q, effort, calls: 0, cpuMs: 0, wallMs: 0, outBytes: 0, inBytes: 0, notSmaller: 0 };
      for (const item of corpus.filter((c) => c.kind === kind)) {
        for (let i = 0; i < REPEAT; i++) {
          const { value, cpuMs, wallMs } = await cpuOf(() => compressImageToMaximum(item.bytes, { maxSide: v.w, quality: v.q, effort }));
          row.calls++;
          row.cpuMs += cpuMs;
          row.wallMs += wallMs;
          if (i === 0) {
            row.inBytes += item.bytes.byteLength;
            row.outBytes += value ? value.bytes.byteLength : item.bytes.byteLength;
            if (!value || value.bytes.byteLength >= item.bytes.byteLength) row.notSmaller++;
          }
        }
      }
      rows.push(row);
    }
  }
}

const images = corpus.length;
console.log(`corpus: ${raws.length} photos -> ${images} stored variants; ${REPEAT} timed calls each; node ${process.version}`);
console.log("kind\tw\tq\teffort\tcpu_ms/call\twall_ms/call\tin_KB\tout_KB\tnot_smaller");
for (const r of rows) {
  const n = r.calls / REPEAT;
  console.log([r.kind, r.w, r.q, r.effort, (r.cpuMs / r.calls).toFixed(1), (r.wallMs / r.calls).toFixed(1), (r.inBytes / 1024 / n).toFixed(1), (r.outBytes / 1024 / n).toFixed(1), `${r.notSmaller}/${n}`].join("\t"));
}
const sum = (effort: number) => {
  const s = rows.filter((r) => r.effort === effort);
  const calls = s.reduce((a, r) => a + r.calls, 0);
  return { cpuMsPerCall: s.reduce((a, r) => a + r.cpuMs, 0) / calls, outKB: s.reduce((a, r) => a + r.outBytes, 0) / 1024, notSmaller: s.reduce((a, r) => a + r.notSmaller, 0), cases: calls / REPEAT };
};
const before = sum(6);
const after = sum(4);
console.log(`\neffort 6: ${before.cpuMsPerCall.toFixed(1)} ms CPU/call, ${before.outKB.toFixed(0)} KB total, not smaller ${before.notSmaller}/${before.cases}`);
console.log(`effort 4: ${after.cpuMsPerCall.toFixed(1)} ms CPU/call, ${after.outKB.toFixed(0)} KB total, not smaller ${after.notSmaller}/${after.cases}`);
console.log(`CPU per resize: ${((1 - after.cpuMsPerCall / before.cpuMsPerCall) * 100).toFixed(0)}% less; bytes: ${((after.outKB / before.outKB - 1) * 100).toFixed(1)}%`);
const out = process.argv.indexOf("--json");
if (out > 0 && process.argv[out + 1]) writeFileSync(process.argv[out + 1], JSON.stringify({ node: process.version, images, repeat: REPEAT, rows, before, after }, null, 2));
