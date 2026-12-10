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
  business: "/business",
  person: "/person",
  "map-ai": "/map-ai",
  live: "/live",
  weather: "/weather",
  "past-shows": "/past-shows",
  events: "/events",
  member: "/member",
  chats: "/chats",
  "chat-join": "/chat-join",
  "friend-add": "/friend-add",
  "my-qr": "/my-qr",
  "chat-devices": "/chat-devices",
  notifications: "/notifications",
  "my-businesses": "/my-businesses",
  itan: "/(tabs)/itan",
  "itan-story": "/itan-story",
  "support-tickets": "/support-tickets",
  stores: "/stores",
  "my-store": "/my-store",
} as const;

export type DeepLinkRoute = keyof typeof DEEP_LINK_ROUTES;

const TAB_ROUTES: DeepLinkRoute[] = ["home", "news", "square", "discover", "radio", "itan"];

/**
 * Website paths that pushes and shared links carry, mapped onto app routes:
 * /news/<slug> → article, any old /forum link → the Square chat hub,
 * /business-directory/<slug> → business, /who-is-who/<slug> → person.
 */
const WEB_ALIASES: { prefix: string[]; route: DeepLinkRoute }[] = [
  { prefix: ["news"], route: "article" },
  { prefix: ["business-directory"], route: "business" },
  { prefix: ["who-is-who"], route: "person" },
  { prefix: ["stores"], route: "stores" },
];

const TAB_ALIASES: Record<string, DeepLinkRoute> = { "": "home", "itan-ilu-mi": "itan", forum: "square", map: "map-ai", events: "events", "business-directory": "discover", "who-is-who": "discover" };

const SEGMENT = /^[a-z0-9-]{1,120}$/i;
/** Member handles: the profiles.handle rule (lowercase letters, digits, underscore). */
const HANDLE = /^[a-z0-9_]{3,24}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Member profiles and chats. /members/<handle> (website) and member/<handle>
 * (app) open a profile; /chats/<conversation id> opens one chat (the screen
 * itself checks membership, so the id grants nothing).
 */
function socialRoute(first: string, rest: string[]): string | null | undefined {
  if (first === "members" || first === "member") {
    if (rest.length !== 1) return null;
    const handle = rest[0].toLowerCase();
    return HANDLE.test(handle) ? `${DEEP_LINK_ROUTES.member}/${handle}` : null;
  }
  // Square chats: /chats opens the hub, /chats/<id> a chat (the screen checks membership),
  // /join/<code> an invite. Old /messages links land on the hub.
  if (first === "chats" || first === "messages") {
    if (!rest.length) return DEEP_LINK_ROUTES.square;
    return rest.length === 1 && UUID.test(rest[0]) && first === "chats" ? `${DEEP_LINK_ROUTES.chats}/${rest[0].toLowerCase()}` : DEEP_LINK_ROUTES.square;
  }
  // The forum was replaced by chats: every old forum link (threads, categories) opens the Square.
  if (first === "forum") return DEEP_LINK_ROUTES.square;
  if (first === "join") {
    return rest.length === 1 && /^[A-Za-z0-9_-]{10,32}$/.test(rest[0]) ? `${DEEP_LINK_ROUTES["chat-join"]}/${rest[0]}` : null;
  }
  // /friend/<code>: someone's personal QR code (scanning it makes you friends).
  if (first === "friend") {
    return rest.length === 1 && /^[A-Za-z0-9]{16}$/.test(rest[0]) ? `${DEEP_LINK_ROUTES["friend-add"]}/${rest[0].toLowerCase()}` : null;
  }
  if (first === "me" && rest.length === 1 && rest[0] === "devices") return DEEP_LINK_ROUTES["chat-devices"];
  return undefined;
}

/**
 * Account pages: the website's dashboard is where notifications live, and its
 * "businesses" sub-page lists a member's own listings (business decisions link there).
 */
function accountRoute(first: string, rest: string[], query = ""): string | null | undefined {
  // Admin alerts open native admin screens; each one checks the staff capability itself.
  if (first === "admin") return adminRoute(rest, query);
  // Support tickets: the list, or one ticket (the screen checks it is yours).
  if (first === "support-tickets") {
    if (!rest.length) return DEEP_LINK_ROUTES["support-tickets"];
    return rest.length === 1 && UUID.test(rest[0]) ? `${DEEP_LINK_ROUTES["support-tickets"]}/${rest[0].toLowerCase()}` : null;
  }
  if (first !== "dashboard") return undefined;
  if (!rest.length) return DEEP_LINK_ROUTES.notifications;
  return rest.length === 1 && rest[0] === "businesses" ? DEEP_LINK_ROUTES["my-businesses"] : null;
}

/**
 * Admin alert links (admin_notification_log.url): /admin/business?id=<uuid> opens
 * the listing review, /admin/support/<uuid> a ticket, /admin/alerts the alert
 * settings, plus a few dashboards. Anything else is refused.
 */
function adminRoute(rest: string[], query: string): string | null {
  const id = /(?:^|&)id=([0-9a-f-]{36})(?:&|$)/i.exec(query)?.[1] ?? "";
  if (rest.length === 1 && rest[0] === "business") return UUID.test(id) ? `/admin/listing-review?id=${id.toLowerCase()}` : null;
  if (rest.length === 2 && rest[0] === "support") return UUID.test(rest[1]) ? `/admin/support/${rest[1].toLowerCase()}` : null;
  if (rest.length === 1 && rest[0] === "alerts") return "/admin/alert-rules";
  if (rest.length === 1 && rest[0] === "chat-moderation") return "/admin/moderation";
  if (rest.length === 1 && rest[0] === "stores") return "/admin/stores";
  if (rest.length === 1 && ["backups", "listings", "itan", "alert-rules", "businesses", "reports"].includes(rest[0])) return `/admin/${rest[0]}`;
  if (rest.length === 1 && rest[0] === "support") return "/admin/support";
  return null;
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
  const query = (path.split("#")[0].split("?")[1] ?? "").slice(0, 300);
  const [first = "", ...rest] = parts;
  const social = socialRoute(first, rest);
  if (social !== undefined) return social;
  const account = accountRoute(first, rest, query);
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
  if (TAB_ROUTES.includes(first as DeepLinkRoute) || first === "map-ai" || first === "live" || first === "weather" || first === "past-shows" || first === "events" || first === "notifications" || first === "my-businesses" || first === "stores" || first === "my-store") {
    return rest.length ? null : DEEP_LINK_ROUTES[first as DeepLinkRoute];
  }
  if (!rest.length) return null;
  const segment = rest[0];
  if (!/^[a-z0-9-]{1,120}$/i.test(segment)) return null;
  return `${DEEP_LINK_ROUTES[first as DeepLinkRoute]}/${segment}`;
}
