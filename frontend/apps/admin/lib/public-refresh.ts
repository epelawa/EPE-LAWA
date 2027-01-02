import { after } from "next/server";
import { invalidateLiveSnapshot } from "../../main/lib/live-snapshot-cache";
import { revalidatePath } from "next/cache";

/**
 * Public pages are cached on the CDN. When staff publish or change something,
 * the pages that show it are marked stale here and rebuilt on their next visit
 * (nothing is rebuilt up front, so this costs nothing until someone visits).
 * The staff workspace runs in the same deployment as the public site, so this
 * clears the same cache. Pages also refresh on their own timer as a backstop.
 */
export type PublicArea =
  | "news"
  | "business"
  | "events"
  | "people"
  | "tourism"
  | "history"
  | "radio"
  | "live"
  | "gallery"
  | "careers"
  | "broadcasters"
  | "pages"
  | "map"
  | "ads"
  | "stores"
  | "everything";

const AREA_PATHS: Record<Exclude<PublicArea, "everything">, readonly string[]> = {
  // "[slug]" paths refresh every page of that kind (for example every story page).
  news: ["/", "/news", "/news/[slug]", "/news/author/[slug]", "/sitemap.xml"],
  // Store pages show the listing's name, logo, area and contacts too.
  business: ["/", "/business-directory", "/business-directory/[slug]", "/business-directory/submit", "/map", "/stores", "/stores/[slug]", "/sitemap.xml"],
  // Homepage "Shop local" row, the store directory and every store page.
  stores: ["/", "/stores", "/stores/[slug]"],
  events: ["/", "/events", "/sitemap.xml"],
  people: ["/who-is-who", "/who-is-who/[slug]", "/sitemap.xml"],
  // The homepage "Out and about" section shows tourism places.
  tourism: ["/", "/tourism", "/tourism/[slug]", "/sitemap.xml"],
  history: ["/itan-ilu-mi"],
  radio: ["/", "/radio", "/radio/programmes", "/radio/reminders"],
  live: ["/", "/live"],
  gallery: ["/gallery"],
  careers: ["/careers"],
  broadcasters: ["/broadcasters"],
  pages: ["/about", "/privacy", "/terms", "/guidelines"],
  map: ["/map", "/map/contribute"],
  ads: ["/", "/radio", "/business-directory", "/business-directory/[slug]"],
};

export function publicPathsFor(areas: readonly PublicArea[]): string[] {
  const paths = new Set<string>();
  for (const area of areas) {
    if (area === "everything") continue;
    for (const path of AREA_PATHS[area]) paths.add(path);
  }
  return [...paths];
}

export function refreshPublic(...areas: PublicArea[]): void {
  try {
    if (areas.includes("live") || areas.includes("everything")) after(async () => { await invalidateLiveSnapshot(); });
    if (areas.includes("everything")) {
      // A restore or a full reset changes content everywhere: drop every cached page at once.
      revalidatePath("/", "layout");
      return;
    }
    for (const path of publicPathsFor(areas)) {
      revalidatePath(path, path.includes("[") ? "page" : undefined);
    }
  } catch (error) {
    // Outside a request (scripts, tests) there is no cache to clear; pages still refresh on their timer.
    console.error("public page refresh skipped", { areas, reason: error instanceof Error ? error.message : "unknown" });
  }
}
