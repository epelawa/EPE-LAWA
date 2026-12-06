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
  member: "/member",
  messages: "/messages",
  notifications: "/notifications",
  "my-businesses": "/my-businesses",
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
/** Member handles: the profiles.handle rule (lowercase letters, digits, underscore). */
const HANDLE = /^[a-z0-9_]{3,24}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Member profiles and private messages. /members/<handle> (website) and
 * member/<handle> (app) open a profile; /messages opens the inbox and
 * /messages/<conversation id> one conversation (the screen itself checks the
 * member is a participant, so the id grants nothing).
 */
function socialRoute(first: string, rest: string[]): string | null | undefined {
  if (first === "members" || first === "member") {
    if (rest.length !== 1) return null;
    const handle = rest[0].toLowerCase();
    return HANDLE.test(handle) ? `${DEEP_LINK_ROUTES.member}/${handle}` : null;
  }
  if (first === "messages") {
    if (!rest.length) return DEEP_LINK_ROUTES.messages;
    return rest.length === 1 && UUID.test(rest[0]) ? `${DEEP_LINK_ROUTES.messages}/${rest[0].toLowerCase()}` : null;
  }
  return undefined;
}

/**
 * Account pages: the website's dashboard is where notifications live, and its
 * "businesses" sub-page lists a member's own listings (business decisions link there).
 */
function accountRoute(first: string, rest: string[]): string | null | undefined {
  // Health alerts sent to admins open the native Backups screen (staff-gated).
  if (first === "admin") return rest.length === 1 && rest[0] === "backups" ? "/admin/backups" : null;
  if (first !== "dashboard") return undefined;
  if (!rest.length) return DEEP_LINK_ROUTES.notifications;
  return rest.length === 1 && rest[0] === "businesses" ? DEEP_LINK_ROUTES["my-businesses"] : null;
}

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
  const social = socialRoute(first, rest);
  if (social !== undefined) return social;
  const account = accountRoute(first, rest);
  if (account !== undefined) return account;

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
  if (TAB_ROUTES.includes(first as DeepLinkRoute) || first === "map-ai" || first === "live" || first === "weather" || first === "past-shows" || first === "events" || first === "notifications" || first === "my-businesses") {
    return rest.length ? null : DEEP_LINK_ROUTES[first as DeepLinkRoute];
  }
  if (!rest.length) return null;
  const segment = rest[0];
  if (!/^[a-z0-9-]{1,120}$/i.test(segment)) return null;
  return `${DEEP_LINK_ROUTES[first as DeepLinkRoute]}/${segment}`;
}
