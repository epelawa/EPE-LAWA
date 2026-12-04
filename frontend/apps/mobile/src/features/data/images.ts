/**
 * Picture URLs under Data Saver: our own stored pictures (R2) are fetched through
 * the website's resizer (GET /api/media/thumb) at phone width and WebP quality 45.
 * Pictures from anywhere else are left alone. Measured on 10 EPE LAWA photos:
 * see scripts/measure-data-saver.ts and docs/DATA_SAVER.md.
 */
import { MEDIA_BASE_URL, SITE_ORIGIN } from "../../lib/config";

export type ThumbWidth = 320 | 480 | 720;

export function savedImageUrl(url: string | null | undefined, width: ThumbWidth, saver: boolean, base: string | null = MEDIA_BASE_URL, site: string = SITE_ORIGIN): string | null | undefined {
  if (!saver || !url || !base) return url;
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
  return `${site}/api/media/thumb?key=${encodeURIComponent(key)}&w=${width}`;
}
