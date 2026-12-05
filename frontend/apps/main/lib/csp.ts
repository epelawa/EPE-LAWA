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
const FRAME_SRC = "frame-src https://www.google.com https://maps.google.com https://*.cloudflarestream.com";

// The admin Live studio (served under /admin by this app too) goes live over WebRTC
// (WHIP POST to customer-*.cloudflarestream.com) and uploads its recording via tus.
const STREAM_CONNECT = ["https://*.cloudflarestream.com", "https://upload.videodelivery.net"];

function connectOrigins(): string[] {
  const origins = ["'self'", ...STREAM_CONNECT];
  try {
    const raw = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (raw && new URL(raw).protocol === "https:") origins.push(new URL(raw).origin);
  } catch {
    // An unusable Supabase URL must never widen or break the policy.
  }
  return origins;
}

export function newCspNonce(): string {
  return btoa(crypto.randomUUID());
}

export function contentSecurityPolicy(nonce: string | null): string {
  const devEval = process.env.NODE_ENV !== "production" ? " 'unsafe-eval'" : "";
  const scriptSrc = nonce ? `'self' 'nonce-${nonce}' 'strict-dynamic'${devEval}` : `'self'${devEval}`;
  const policy = [...DIRECTIVES, `script-src ${scriptSrc}`, `connect-src ${connectOrigins().join(" ")}`, FRAME_SRC];
  return policy.join("; ") + ";";
}
