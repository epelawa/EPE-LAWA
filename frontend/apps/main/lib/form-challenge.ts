import "server-only";

export type ChallengeAction = "enquiry" | "support_open" | "support_find";
export type ChallengeResult = { ok: true } | { ok: false; message: string };
const UNAVAILABLE = "Security verification is temporarily unavailable. Nothing was saved or emailed. Please try again later.";
const REFUSED = "Please complete the security verification and submit again. Nothing was saved or emailed.";
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** No permissive production fallback. Tokens are verified once, never retried or logged. */
export async function verifyFormChallenge(token: unknown, action: ChallengeAction): Promise<ChallengeResult> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim();
  const production = process.env.NODE_ENV === "production" || process.env.VERCEL === "1";
  // Only ordinary unconfigured local development is exempt; deployed/test-key setups verify.
  if (!production && !secret && !siteKey) return { ok: true };
  if (!secret || !siteKey) return { ok: false, message: UNAVAILABLE };
  if (typeof token !== "string" || !token.trim() || token.length > 2048) return { ok: false, message: REFUSED };
  let hostname: string;
  try {
    const configured = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "");
    if (configured.protocol !== "https:" || configured.username || configured.password || configured.pathname !== "/" || configured.search || configured.hash || configured.port) throw new Error("configuration");
    hostname = configured.hostname;
  } catch { return { ok: false, message: UNAVAILABLE }; }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error("verification deadline")); }, 5000);
    });
    const result = await Promise.race([
      (async () => {
        const response = await fetch(VERIFY_URL, {
          method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ secret, response: token }),
          signal: controller.signal, cache: "no-store", redirect: "error", credentials: "omit",
        });
        if (!response.ok) return null;
        return await response.json() as { success?: unknown; hostname?: unknown; action?: unknown; challenge_ts?: unknown };
      })(), timeout,
    ]);
    if (!result) return { ok: false, message: UNAVAILABLE };
    const at = typeof result.challenge_ts === "string" ? Date.parse(result.challenge_ts) : NaN;
    if (result.success !== true || result.hostname !== hostname || result.action !== action || !Number.isFinite(at) || at > Date.now() + 30_000 || Date.now() - at > 300_000) return { ok: false, message: REFUSED };
    return { ok: true };
  } catch { return { ok: false, message: UNAVAILABLE }; }
  finally { if (timer) clearTimeout(timer); }
}
