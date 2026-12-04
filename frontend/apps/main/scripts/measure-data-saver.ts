/// <reference types="node" />
/**
 * Measures the Data Saver picture saving on real EPE LAWA photos: the bytes the
 * app downloads today (the stored upload) versus what /api/media/thumb returns
 * (same function, same settings). Run:
 *   node_modules/.bin/tsx frontend/apps/main/scripts/measure-data-saver.ts
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { compressImageToMaximum, optimizeUploadedImage } from "@epelawa/image-optimizer/optimize";

const root = new URL("../public/", import.meta.url).pathname;
const candidates = [
  ...readdirSync(join(root, "hero")).filter((f) => /\.(jpe?g|webp|png)$/i.test(f)).map((f) => join(root, "hero", f)),
  ...readdirSync(join(root, "hero/optimized/webp")).filter((f) => f.endsWith("-1280.webp")).slice(0, 4).map((f) => join(root, "hero/optimized/webp", f)),
  join(root, "epe-lagoon-editorial.webp"),
].filter((path) => statSync(path).isFile());

const widths = [320, 480, 720] as const;
let original = 0;
const totals: Record<number, number> = { 320: 0, 480: 0, 720: 0 };
console.log("file\toriginal\tw320\tw480\tw720");
for (const path of candidates) {
  // What the app downloads today: the picture as the upload pipeline stores it.
  const raw = readFileSync(path);
  const stored = await optimizeUploadedImage(new Uint8Array(raw), path.endsWith(".webp") ? "image/webp" : "image/jpeg").catch(() => null);
  const input = stored ? Buffer.from(stored.bytes) : raw;
  const row: string[] = [path.replace(root, ""), String(input.byteLength)];
  original += input.byteLength;
  for (const width of widths) {
    const out = await compressImageToMaximum(input, { maxSide: width, quality: 45 });
    // The route falls back to the original when the result is not smaller.
    const bytes = out && out.bytes.byteLength < input.byteLength ? out.bytes.byteLength : input.byteLength;
    totals[width] += bytes;
    row.push(String(bytes));
  }
  console.log(row.join("\t"));
}
console.log(`\n${candidates.length} pictures, as stored ${(original / 1024).toFixed(0)} KB`);
for (const width of widths) {
  console.log(`w=${width}: ${(totals[width] / 1024).toFixed(0)} KB → saving ${((1 - totals[width] / original) * 100).toFixed(1)}%`);
}
