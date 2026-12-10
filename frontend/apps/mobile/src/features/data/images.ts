import { MEDIA_BASE_URL, SITE_ORIGIN } from "../../lib/config";
import { thumbUrl, type ThumbWidth } from "./images-core";

export type { ThumbWidth } from "./images-core";

/** Data Saver picture URL (see images-core.ts); unchanged when Data Saver is off. */
export function savedImageUrl(url: string | null | undefined, width: ThumbWidth, saver: boolean): string | null | undefined {
  return thumbUrl(url, width, saver, MEDIA_BASE_URL, SITE_ORIGIN);
}

/**
 * Small pictures (avatars, list thumbnails, product tiles): always resized to `width`
 * by our resizer — sharp at quality 70, or 45 with Data Saver. Lighter on data,
 * memory and the picture cache than the full-size original.
 */
export function smallImageUrl(url: string | null | undefined, width: ThumbWidth, saver: boolean): string | null | undefined {
  return thumbUrl(url, width, saver, MEDIA_BASE_URL, SITE_ORIGIN, true);
}
