/** Pure helpers for the news picture clean-up (see news-media.ts). */

/** Uploaded news covers live under this folder (see storeCoverUpload in actions.ts). */
export const NEWS_MEDIA_PREFIX = "media/covers/";

/** The storage key for a picture link, when it is one of our own news uploads. */
export function newsMediaKey(url: string, publicBase = process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL): string | null {
  if (!publicBase || typeof url !== "string") return null;
  let base: URL;
  let target: URL;
  try {
    base = new URL(publicBase);
    target = new URL(url);
  } catch {
    return null;
  }
  if (base.protocol !== "https:" || target.protocol !== "https:" || target.origin !== base.origin) return null;
  const prefix = `${base.pathname.replace(/\/+$/, "")}/`;
  if (!target.pathname.startsWith(prefix)) return null;
  let key: string;
  try {
    key = target.pathname.slice(prefix.length).split("/").map(decodeURIComponent).join("/");
  } catch {
    return null;
  }
  if (!key.startsWith(NEWS_MEDIA_PREFIX) || key.split("/").some((part) => !part || part === "." || part === "..")) return null;
  return key;
}
