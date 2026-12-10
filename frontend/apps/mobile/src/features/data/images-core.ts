/**
 * Picture URLs under Data Saver: our own stored pictures (R2) are fetched through
 * the website's resizer (GET /api/media/thumb) at phone width and WebP quality 45.
 * Pictures from anywhere else are left alone. Measured on 10 EPE LAWA photos:
 * see scripts/measure-data-saver.ts and docs/DATA_SAVER.md.
 *
 * `always`: small pictures (avatars, list thumbnails, product tiles) go through the
 * resizer even without Data Saver, at quality 70 — a 76-point thumbnail never
 * downloads a 3 MB original. Data Saver still wins (quality 45).
 */

export type ThumbWidth = 320 | 480 | 720;

export function thumbUrl(url: string | null | undefined, width: ThumbWidth, saver: boolean, base: string | null, site: string, always = false): string | null | undefined {
  if ((!saver && !always) || !url || !base) return url;
  const prefix = `${base.replace(/\/+$/, "")}/`;
  if (!url.startsWith(prefix)) return url;
  const encodedKey = url.slice(prefix.length).split(/[?#]/)[0];
  let key: string;
  try {
    key = encodedKey.split("/").map(decodeURIComponent).join("/");
  } catch {
    return url;
  }
  if (!key || key.length > 400) return url;
  return `${site}/api/media/thumb?key=${encodeURIComponent(key)}&w=${width}${saver ? "" : "&q=70"}`;
}
