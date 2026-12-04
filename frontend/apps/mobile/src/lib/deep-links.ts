/**
 * Deep-link allowlist (master prompt Part 16: safe deep-link handling).
 * Push and external links may only navigate to these in-app routes;
 * anything else falls back to Home. Every entry must match a real route
 * file (asserted by frontend/tests/mobile-push.test.mjs).
 */
export const DEEP_LINK_ROUTES = {
  home: "/(tabs)/home",
  news: "/(tabs)/news",
  square: "/(tabs)/square",
  discover: "/(tabs)/discover",
  radio: "/(tabs)/radio",
  article: "/article",
  thread: "/thread",
  business: "/business",
  person: "/person",
  "map-ai": "/map-ai",
  live: "/live",
  weather: "/weather",
  "past-shows": "/past-shows",
  events: "/events",
} as const;

export type DeepLinkRoute = keyof typeof DEEP_LINK_ROUTES;

const TAB_ROUTES: DeepLinkRoute[] = ["home", "news", "square", "discover", "radio"];

/**
 * Website paths that pushes and shared links carry, mapped onto app routes:
 * /news/<slug> → article, /forum/thread/<slug> → thread,
 * /business-directory/<slug> → business, /who-is-who/<slug> → person.
 */
const WEB_ALIASES: { prefix: string[]; route: DeepLinkRoute }[] = [
  { prefix: ["news"], route: "article" },
  { prefix: ["forum", "thread"], route: "thread" },
  { prefix: ["business-directory"], route: "business" },
  { prefix: ["who-is-who"], route: "person" },
];

const TAB_ALIASES: Record<string, DeepLinkRoute> = { "": "home", forum: "square", map: "map-ai", events: "events", "business-directory": "discover", "who-is-who": "discover" };

const SEGMENT = /^[a-z0-9-]{1,120}$/i;

function pathOf(raw: string): string | null {
  const value = raw.trim();
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (!/(^|\.)epelawa\.com$/i.test(url.hostname)) return null;
      return url.pathname;
    } catch {
      return null;
    }
  }
  if (value.startsWith("epelawa://")) return `/${value.slice("epelawa://".length)}`;
  return value;
}

/** Resolve a raw link (path, epelawa:// or https://epelawa.com URL) to a validated route, or null. */
export function resolveDeepLink(rawPath: string | null | undefined): string | null {
  if (!rawPath) return null;
  const path = pathOf(rawPath);
  if (path === null) return null;
  const parts = path.split(/[?#]/)[0].split("/").filter(Boolean);
  const [first = "", ...rest] = parts;

  for (const alias of WEB_ALIASES) {
    const head = parts.slice(0, alias.prefix.length);
    const tail = parts.slice(alias.prefix.length);
    if (alias.prefix.every((piece, index) => head[index] === piece) && tail.length === 1 && SEGMENT.test(tail[0])) {
      return `${DEEP_LINK_ROUTES[alias.route]}/${tail[0]}`;
    }
  }
  if (parts.length <= 1 && first in TAB_ALIASES) return DEEP_LINK_ROUTES[TAB_ALIASES[first]];

  if (!first || !(first in DEEP_LINK_ROUTES)) return null;
  if (rest.length > 1) return null;
  // Tab roots never take segments; detail routes take exactly one.
  if (TAB_ROUTES.includes(first as DeepLinkRoute) || first === "map-ai" || first === "live" || first === "weather" || first === "past-shows" || first === "events") {
    return rest.length ? null : DEEP_LINK_ROUTES[first as DeepLinkRoute];
  }
  if (!rest.length) return null;
  const segment = rest[0];
  if (!/^[a-z0-9-]{1,120}$/i.test(segment)) return null;
  return `${DEEP_LINK_ROUTES[first as DeepLinkRoute]}/${segment}`;
}
