import { themeScript } from "./theme";

const DIRECTIVES = [
  `default-src 'self'`,
  `base-uri 'self'`,
  `object-src 'none'`,
  `frame-ancestors 'none'`,
  `form-action 'self'`,
  `worker-src 'self'`,
  `manifest-src 'self'`,
  `font-src 'self'`,
  `style-src 'self' 'unsafe-inline'`,
  `img-src 'self' data: https:`,
  `media-src 'self' https:`,
  `upgrade-insecure-requests`,
];

// The /map pages embed keyless Google Maps preview frames, so Google's map origins are
// always framable; without an explicit frame-src the iframe falls back to default-src
// 'self' and is blocked.
// Live News plays in Cloudflare Stream's own player frame (customer-*.cloudflarestream.com).
const FRAME_SRC = "frame-src https://challenges.cloudflare.com https://www.google.com https://maps.google.com https://*.cloudflarestream.com https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com";

// The admin Live studio (served under /admin by this app too) goes live over WebRTC
// (WHIP POST to customer-*.cloudflarestream.com) and uploads its recording via tus.
// Photos go straight from the browser to image storage with a short-lived signed link.
const STREAM_CONNECT = ["https://*.cloudflarestream.com", "https://upload.videodelivery.net", "https://*.r2.cloudflarestorage.com"];

// The /map live map asks the public road router for the route between two points
// (the same router the app's map uses); map tiles are images (img-src https:).
const MAP_CONNECT = ["https://router.project-osrm.org"];

function connectOrigins(): string[] {
  const origins = ["'self'", "https://challenges.cloudflare.com", ...STREAM_CONNECT, ...MAP_CONNECT];
  try {
    const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (raw && new URL(raw).protocol === "https:") {
      const supabase = new URL(raw);
      // Realtime connects over wss://, not https://, so the very same host needs its
      // socket scheme too; without it the browser blocks every live subscription
      // (listener counts, open-now updates) on the public pages with its own CSP.
      origins.push(supabase.origin, `wss://${supabase.host}`);
    }
  } catch {
    // An unusable Supabase URL must never widen or break the policy.
  }
  try {
    const dsn = new URL(process.env.NEXT_PUBLIC_SENTRY_DSN || "");
    if (dsn.protocol === "https:" && /(^|\.)ingest(?:\.[a-z]+)?\.sentry\.io$/.test(dsn.hostname)) origins.push(dsn.origin);
  } catch { /* missing monitoring never widens CSP */ }
  return origins;
}

export function newCspNonce(): string {
  return btoa(crypto.randomUUID());
}

/**
 * Private pages (staff workspace, member dashboard, sign-in and account links,
 * support tickets) are rendered for one person on every visit, so they keep the
 * strict per-visit script code (nonce). Every other page is public and is served
 * from the CDN cache, where a per-visit code cannot exist; those pages use the
 * standard cached-site rule instead (scripts from this site and inline scripts).
 * Each listed path must render per request (it reads the session), otherwise its
 * cached HTML would carry no nonce and its scripts would be blocked.
 */
const STRICT_PATHS = [/^\/admin(?:\/|$)/, /^\/dashboard(?:\/|$)/, /^\/auth\//, /^\/login(?:\/|$)/, /^\/support\/ticket\//];
export function usesStrictScriptPolicy(pathname: string): boolean {
  return STRICT_PATHS.some((pattern) => pattern.test(pathname));
}

let themeHash: Promise<string> | null = null;
/** Hash of the inline theme script, so it runs under the strict policy without a nonce attribute. */
export function themeScriptHash(): Promise<string> {
  themeHash ??= crypto.subtle.digest("SHA-256", new TextEncoder().encode(themeScript)).then((digest) => {
    let binary = "";
    for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
    return `'sha256-${btoa(binary)}'`;
  });
  return themeHash;
}

export function contentSecurityPolicy(nonce: string | null, scriptHashes: readonly string[] = []): string {
  const devEval = process.env.NODE_ENV !== "production" ? " 'unsafe-eval'" : "";
  const hashes = scriptHashes.length ? ` ${scriptHashes.join(" ")}` : "";
  const scriptSrc = nonce ? `'self' 'nonce-${nonce}' 'strict-dynamic'${hashes}${devEval}` : `'self' https://challenges.cloudflare.com${devEval}`;
  const policy = [...DIRECTIVES, `script-src ${scriptSrc}`, `connect-src ${connectOrigins().join(" ")}`, FRAME_SRC];
  return policy.join("; ") + ";";
}

/** Policy for cached public pages: no per-visit code, so inline scripts are allowed by rule. */
export function publicContentSecurityPolicy(): string {
  const devEval = process.env.NODE_ENV !== "production" ? " 'unsafe-eval'" : "";
  const policy = [...DIRECTIVES, `script-src 'self' https://challenges.cloudflare.com 'unsafe-inline'${devEval}`, `connect-src ${connectOrigins().join(" ")}`, FRAME_SRC];
  return policy.join("; ") + ";";
}
