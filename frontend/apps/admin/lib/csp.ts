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

// Live studio: the camera goes live over WebRTC (WHIP POST to customer-*.cloudflarestream.com)
// and its recording is uploaded resumably (tus) straight to Cloudflare; the monitor and the
// recordings play in Cloudflare's own Stream Player frame.
const STREAM_CONNECT = ["https://*.cloudflarestream.com", "https://upload.videodelivery.net"];
const FRAME_SRC = "frame-src https://www.openstreetmap.org https://*.cloudflarestream.com";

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
  return [...DIRECTIVES, `script-src ${scriptSrc}`, `connect-src ${connectOrigins().join(" ")}`, FRAME_SRC].join("; ") + ";";
}
