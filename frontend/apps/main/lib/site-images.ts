/**
 * The homepage photos (public/hero and public/home-hero, about 17 MB in 220
 * files) can be served from the public R2 bucket instead of the website.
 * Downloads from R2 cost nothing, while every photo the website serves counts
 * towards the hosting plan's data transfer.
 *
 * How to switch over:
 *  1. The "Site images to R2" workflow copies both folders to the bucket under
 *     site/ (it runs on its own when the photos change on main, or by hand).
 *  2. When its run is green, set NEXT_PUBLIC_SITE_IMAGES_FROM_R2=1 in Vercel
 *     (NEXT_PUBLIC_R2_PUBLIC_BASE_URL is already set) and redeploy.
 *  3. After checking on a phone that the photos load from the R2 address, the
 *     local folders can be deleted, in the same change as updating the "Site
 *     images to R2" workflow (it reads them) and the local-file tests.
 * Until step 2 nothing changes: the paths stay on the website.
 */
export const SITE_IMAGE_PREFIX = "site";
const HOSTED_PATH = /^\/(?:hero|home-hero)\/[A-Za-z0-9/_.-]+\.(?:avif|webp|jpe?g|png)$/;

// Literal process.env reads so Next.js inlines them into the browser bundle.
const FLAG = process.env.NEXT_PUBLIC_SITE_IMAGES_FROM_R2;
const BASE = process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL;

/** "https://media.example.com/site" when the switch is on and the base is a clean https URL, else null. */
export function siteImageBase(flag: string | undefined = FLAG, base: string | undefined = BASE): string | null {
  if (flag?.trim() !== "1" || !base) return null;
  try {
    const url = new URL(base.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}/${SITE_IMAGE_PREFIX}`;
  } catch {
    return null;
  }
}

/** A homepage photo path on R2 when switched on; any other path is returned unchanged. */
export function siteImageUrl(src: string, base: string | null = siteImageBase()): string {
  if (!base || !HOSTED_PATH.test(src) || src.includes("..")) return src;
  return `${base}${src}`;
}

/** The R2 origin to preconnect to, or null while photos are served by the website. */
export function siteImageOrigin(base: string | null = siteImageBase()): string | null {
  return base ? new URL(base).origin : null;
}
