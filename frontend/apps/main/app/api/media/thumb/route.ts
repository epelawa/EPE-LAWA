import { compressImageToMaximum, THUMBNAIL_WEBP_EFFORT } from "@epelawa/image-optimizer/optimize";
import { publicMediaUrl } from "../../../../lib/media";
import { correlationId, perfLog, type PerfOutcome } from "../../../../lib/perf-log";
import { ORIGINAL_REDIRECT_CACHE, THUMB_CACHE, TRANSIENT_REDIRECT_CACHE, thumbQueryProblem } from "../../../../lib/thumb-cache";

/**
 * Data Saver pictures for the app: GET /api/media/thumb?key=<R2 key>&w=320|480|720[&q=70]
 *
 * q=70 is for small pictures the app always resizes (avatars, list thumbnails, product
 * tiles) so they look sharp without the full-size original; Data Saver uses the default 45.
 *
 * Fetches one of OUR stored images (only R2 keys under NEXT_PUBLIC_R2_PUBLIC_BASE_URL —
 * never an arbitrary URL, so this is not an open proxy), shrinks it to phone width
 * and re-encodes it as WebP at a lower quality. The CDN keeps each size for 30 days,
 * so each picture is resized about once a month whatever the number of readers.
 * Any failure redirects to the original picture, so the app always shows something.
 *
 * Compute (docs/performance/PERFORMANCE_AUDIT.md):
 * - The encoder runs at THUMBNAIL_WEBP_EFFORT (4), not the storage desk's 6: measured
 *   about 68% less CPU per resize for about 6% more bytes, and logos/flat graphics
 *   no longer take over a second each.
 * - When the original is already the smaller picture, or cannot be resized (SVG, GIF,
 *   too large, not decodable), the redirect is the permanent answer for that key and is
 *   CDN-cached too. Before, it carried no Cache-Control, so every view of such a picture
 *   downloaded, decoded and re-encoded it again only to redirect.
 * - A temporary upstream failure (timeout, 5xx) redirects with a one-minute cache only.
 * - Query strings other than the shapes real callers send are refused (lib/thumb-cache.ts
 *   thumbQueryProblem): the CDN keys on the raw query, so `&x=1` or `w=0x140` would
 *   otherwise each force a fresh fetch and resize of the same picture.
 */
export const runtime = "nodejs";
export const maxDuration = 15;

const WIDTHS = new Set([320, 480, 720]);
const QUALITY = 45;
/** Allowed qualities: 45 (Data Saver, default) and 70 (everyday small thumbnails). */
const QUALITIES = new Set([45, 70]);
const MAX_SOURCE_BYTES = 12 * 1024 * 1024;

function redirect(location: string, cacheControl: string): Response {
  return new Response(null, { status: 302, headers: { Location: location, "Cache-Control": cacheControl } });
}

export async function GET(request: Request) {
  const started = performance.now();
  const cid = correlationId(request.headers);
  const done = (outcome: PerfOutcome, category: string) =>
    perfLog({ route: "/api/media/thumb", op: "resize", ms: performance.now() - started, outcome, cache: "miss", category, cid });

  const url = new URL(request.url);
  const invalid = () => Response.json({ error: "invalid" }, { status: 400, headers: { "Cache-Control": "public, max-age=3600" } });
  // Only the exact shapes the app and storage desk send: each other spelling would be its own CDN entry.
  if (thumbQueryProblem(url.search)) return invalid();
  const params = url.searchParams;
  const key = params.get("key") ?? "";
  const width = Number(params.get("w"));
  const quality = params.has("q") ? Number(params.get("q")) : QUALITY;
  const source = key.length <= 400 ? publicMediaUrl(key) : null;
  if (!source || !WIDTHS.has(width) || !QUALITIES.has(quality)) return invalid();
  const original = (category: string) => { done("fallback", category); return redirect(source, ORIGINAL_REDIRECT_CACHE); };
  const transient = (category: string) => { done("fallback", category); return redirect(source, TRANSIENT_REDIRECT_CACHE); };
  try {
    const upstream = await fetch(source, { signal: AbortSignal.timeout(8_000), cache: "no-store" });
    if (!upstream.ok) return upstream.status === 404 || upstream.status === 410 ? original("gone") : transient("upstream");
    const type = upstream.headers.get("content-type") ?? "";
    const length = Number(upstream.headers.get("content-length") ?? "0");
    if (!type.startsWith("image/") || /svg|gif/.test(type) || length > MAX_SOURCE_BYTES) return original("not_resizable");
    const input = new Uint8Array(await upstream.arrayBuffer());
    if (input.byteLength > MAX_SOURCE_BYTES) return original("not_resizable");
    const small = await compressImageToMaximum(input, { maxSide: width, quality, effort: THUMBNAIL_WEBP_EFFORT });
    if (!small) return original("decode");
    // Never send something bigger than the original.
    if (small.bytes.byteLength >= input.byteLength) return original("not_smaller");
    done("ok", "resized");
    return new Response(new Uint8Array(small.bytes), {
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(small.bytes.byteLength),
        "Cache-Control": THUMB_CACHE,
        "X-Original-Bytes": String(input.byteLength),
      },
    });
  } catch {
    return transient("upstream");
  }
}
