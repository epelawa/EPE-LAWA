/**
 * Deep-link allowlist (master prompt Part 16: safe deep-link handling).
 * Push and external links may only navigate to these in-app routes;
 * anything else falls back to Home.
 */
export const DEEP_LINK_ROUTES = {
  home: "/(tabs)/home",
  news: "/(tabs)/news",
  square: "/(tabs)/square",
  discover: "/(tabs)/discover",
  radio: "/(tabs)/radio",
  article: "/article",
  thread: "/square/thread",
  business: "/businesses",
  person: "/people",
  "map-ai": "/map-ai",
  player: "/player",
  notifications: "/notifications",
  profile: "/profile",
  settings: "/settings",
} as const;

export type DeepLinkRoute = keyof typeof DEEP_LINK_ROUTES;

const TAB_ROUTES: DeepLinkRoute[] = ["home", "news", "square", "discover", "radio"];

/** Resolve a raw link path (e.g. "/article/my-story") to a validated route, or null. */
export function resolveDeepLink(rawPath: string | null | undefined): string | null {
  if (!rawPath) return null;
  const path = rawPath.split("?")[0].replace(/\/+$/, "");
  const [first, ...rest] = path.split("/").filter(Boolean);
  if (!first || !(first in DEEP_LINK_ROUTES)) return null;
  if (rest.length > 1) return null;
  // Tab roots never take segments; detail routes take exactly one.
  if (TAB_ROUTES.includes(first as DeepLinkRoute)) {
    return rest.length ? null : DEEP_LINK_ROUTES[first as DeepLinkRoute];
  }
  if (!rest.length) return null;
  const segment = rest[0];
  if (!/^[a-z0-9-]{1,120}$/i.test(segment)) return null;
  return `${DEEP_LINK_ROUTES[first as DeepLinkRoute]}/${segment}`;
}
