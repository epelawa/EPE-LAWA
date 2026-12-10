import { compressImageToMaximum } from "@epelawa/image-optimizer/optimize";
import { publicMediaUrl } from "../../../../lib/media";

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
 */
export const runtime = "nodejs";
export const maxDuration = 15;

const WIDTHS = new Set([320, 480, 720]);
const QUALITY = 45;
/** Allowed qualities: 45 (Data Saver, default) and 70 (everyday small thumbnails). */
const QUALITIES = new Set([45, 70]);
const MAX_SOURCE_BYTES = 12 * 1024 * 1024;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const key = params.get("key") ?? "";
  const width = Number(params.get("w"));
  const quality = params.has("q") ? Number(params.get("q")) : QUALITY;
  const source = key.length <= 400 ? publicMediaUrl(key) : null;
  if (!source || !WIDTHS.has(width) || !QUALITIES.has(quality)) return Response.json({ error: "invalid" }, { status: 400, headers: { "Cache-Control": "public, max-age=3600" } });
  const fallback = () => Response.redirect(source, 302);
  try {
    const upstream = await fetch(source, { signal: AbortSignal.timeout(8_000), cache: "no-store" });
    const type = upstream.headers.get("content-type") ?? "";
    const length = Number(upstream.headers.get("content-length") ?? "0");
    if (!upstream.ok || !type.startsWith("image/") || /svg|gif/.test(type) || length > MAX_SOURCE_BYTES) return fallback();
    const input = new Uint8Array(await upstream.arrayBuffer());
    if (input.byteLength > MAX_SOURCE_BYTES) return fallback();
    const small = await compressImageToMaximum(input, { maxSide: width, quality });
    // Never send something bigger than the original.
    if (!small || small.bytes.byteLength >= input.byteLength) return fallback();
    return new Response(new Uint8Array(small.bytes), {
      headers: {
        "Content-Type": "image/webp",
        "Content-Length": String(small.bytes.byteLength),
        "Cache-Control": "public, max-age=604800, s-maxage=2592000, stale-while-revalidate=86400",
        "X-Original-Bytes": String(input.byteLength),
      },
    });
  } catch {
    return fallback();
  }
}
