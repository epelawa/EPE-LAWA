/**
 * Same-origin guard for browser writes to /api/* (Turn 28 security pass).
 *
 * Member and visitor endpoints (push subscriptions, chat photo uploads,
 * map assistant, analytics beacons…) act on the caller's cookies. Supabase's
 * SameSite=Lax cookies already stop most cross-site POSTs; this is the second
 * layer: a browser always sends Origin (or Sec-Fetch-Site) on a cross-origin
 * write, so anything that says it came from another site is refused before the
 * route runs. Machine endpoints authenticate with their own secret or nonce and
 * are exempt.
 */
const MACHINE_PREFIXES = [
  "/api/cron/",
  "/api/ai/tick",
  "/api/live/sweep",
  "/api/public/refresh",
  "/api/push/dispatch",
  "/api/push/scheduled",
  "/api/push/member",
  "/api/auth/send-email",
  "/api/health/",
  "/api/auth/email-queue",
  "/api/webhooks/",
];

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function isMachineApiPath(pathname: string): boolean {
  return MACHINE_PREFIXES.some((prefix) => pathname === prefix.replace(/\/$/, "") || pathname.startsWith(prefix));
}

export function crossSiteApiWrite(method: string, pathname: string, headers: Headers): boolean {
  if (SAFE_METHODS.has(method.toUpperCase()) || !pathname.startsWith("/api/") || isMachineApiPath(pathname)) return false;
  const host = (headers.get("x-forwarded-host") ?? headers.get("host") ?? "").split(",")[0].trim().toLowerCase();
  const origin = headers.get("origin");
  if (origin && origin !== "null") {
    try {
      return new URL(origin).host.toLowerCase() !== host;
    } catch {
      return true;
    }
  }
  if (origin === "null") return true;
  // No Origin (older browsers on same-origin requests, server-side callers): only a
  // browser that explicitly reports a cross-site fetch is refused.
  return headers.get("sec-fetch-site") === "cross-site";
}
