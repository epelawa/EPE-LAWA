import "server-only";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { siteUrl } from "./site";
import type { TurnstileAction } from "./turnstile-actions";

/**
 * Cloudflare Turnstile verification (canonical siteverify, per Cloudflare's
 * Turnstile Spin contract):
 *   - token present, string, ≤ 2048 chars
 *   - POST to siteverify with the secret, the token and the visitor's IP (10 s timeout)
 *   - success === true AND action === the surface's action AND hostname in the allowlist
 * Anything else fails closed. Tokens are single-use at Cloudflare, so a replay fails.
 *
 * Opt-in by environment: with no secret nothing changes for the forms. With the
 * secret set, a submission without a valid widget response is rejected.
 */

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MAX_TOKEN = 2048;

export function turnstileSiteKey(): string | null {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || null;
}

/**
 * Frontend hostnames this deployment accepts. TURNSTILE_HOSTNAMES (comma list)
 * wins; otherwise the site host and its www twin. localhost is only ever added
 * outside production.
 */
export function turnstileHostnames(env: NodeJS.ProcessEnv = process.env): Set<string> {
  const configured = (env.TURNSTILE_HOSTNAMES ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  const hosts = new Set<string>(configured);
  if (!hosts.size) {
    try {
      const host = new URL(siteUrl).hostname.toLowerCase();
      hosts.add(host);
      hosts.add(host.startsWith("www.") ? host.slice(4) : `www.${host}`);
    } catch { /* empty set fails closed */ }
  }
  const production = env.VERCEL_ENV === "production" || (env.NODE_ENV === "production" && !env.VERCEL_ENV);
  if (production) { hosts.delete("localhost"); hosts.delete("127.0.0.1"); }
  else if (!configured.length) { hosts.add("localhost"); hosts.add("127.0.0.1"); }
  return hosts;
}

async function visitorIp(): Promise<string | null> {
  try {
    const h = await headers();
    const candidate = h.get("cf-connecting-ip")?.trim() || h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "";
    return isIP(candidate) ? candidate : null;
  } catch { return null; }
}

export type TurnstileVerdict = "off" | "pass" | "fail";

type SiteverifyResult = { success?: unknown; action?: unknown; hostname?: unknown; "error-codes"?: unknown };

/** Pure decision on a siteverify payload (exported for tests). */
export function judgeSiteverify(payload: unknown, expectedAction: TurnstileAction, hostnames: Set<string>): TurnstileVerdict {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return "fail";
  const result = payload as SiteverifyResult;
  if (result.success !== true) return "fail";
  if (result.action !== expectedAction) return "fail";
  if (typeof result.hostname !== "string" || !hostnames.has(result.hostname.toLowerCase())) return "fail";
  return "pass";
}

export async function verifyTurnstile(form: FormData, expectedAction: TurnstileAction): Promise<TurnstileVerdict> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  // Both halves or nothing: a secret without a site key would reject every
  // submission because no widget can render to produce a token.
  if (!secret || !turnstileSiteKey()) return "off";
  const token = form.get("cf-turnstile-response");
  const hostnames = turnstileHostnames();
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN || hostnames.size === 0) return "fail";
  try {
    const body = new URLSearchParams({ secret, response: token });
    const ip = await visitorIp();
    if (ip) body.set("remoteip", ip);
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return "fail";
    const payload: unknown = await response.json();
    const verdict = judgeSiteverify(payload, expectedAction, hostnames);
    if (verdict === "fail") {
      const codes = (payload as SiteverifyResult)?.["error-codes"];
      console.warn("turnstile rejected", { action: expectedAction, codes: Array.isArray(codes) ? codes.slice(0, 4) : null });
    }
    return verdict;
  } catch {
    return "fail";
  }
}

/**
 * Secret health probe: sends a deliberately invalid token. A valid secret makes
 * Cloudflare answer `invalid-input-response`; a wrong one adds `invalid-input-secret`.
 * Never returns or logs the secret.
 */
export async function turnstileSecretHealth(): Promise<{ configured: boolean; siteKey: boolean; secretValid: boolean | null; hostnames: string[] }> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  const base = { configured: Boolean(secret), siteKey: Boolean(turnstileSiteKey()), hostnames: [...turnstileHostnames()] };
  if (!secret) return { ...base, secretValid: null };
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: "XXXX.DUMMY.TOKEN.XXXX" }).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await response.json()) as SiteverifyResult;
    const codes = Array.isArray(data["error-codes"]) ? (data["error-codes"] as unknown[]) : [];
    return { ...base, secretValid: data.success === false && codes.includes("invalid-input-response") && !codes.includes("invalid-input-secret") };
  } catch {
    return { ...base, secretValid: null };
  }
}
