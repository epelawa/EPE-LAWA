import { createHash, timingSafeEqual } from "node:crypto";
import { humanCheckMode } from "../../../../lib/human-check";
import { turnstileSecretHealth } from "../../../../lib/turnstile";

/**
 * Turnstile health check for the owner. Same gate as /api/health/email
 * (EMAIL_HEALTH_TOKEN; wrong or missing token → 404). Reports whether the
 * site key and secret are configured, whether Cloudflare accepts the secret
 * (via a deliberately invalid token), the accepted hostnames and which human
 * check the forms are using. Never returns the secret.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow" } as const;
const digest = (value: string) => createHash("sha256").update(value).digest();

function authorised(token: string | null): boolean {
  const expected = process.env.EMAIL_HEALTH_TOKEN?.trim();
  if (!expected || expected.length < 24 || !token) return false;
  return timingSafeEqual(digest(token), digest(expected));
}

export async function GET(request: Request): Promise<Response> {
  if (!authorised(new URL(request.url).searchParams.get("token"))) return new Response("Not found", { status: 404, headers: HEADERS });
  const health = await turnstileSecretHealth();
  return Response.json({ ok: health.configured && health.siteKey && health.secretValid === true, mode: humanCheckMode(), ...health }, { headers: HEADERS });
}
