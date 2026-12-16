import { afterEach, describe, expect, it, vi } from "vitest";
import {
  adminGoogleReturnIssue,
  createAdminOAuthStart,
  oauthStateMatches,
  pkceChallenge,
  verifierForReturn,
  readAdminOAuthCookie,
  trustedAdminOrigin,
} from "../apps/admin/lib/google-oauth";
import { crossSiteApiWrite } from "../apps/main/lib/api-origin";

describe("staff Google sign-in (PKCE + state)", () => {
  it("builds a Supabase authorize URL with an S256 challenge and a state-bearing callback on the same host", async () => {
    const start = await createAdminOAuthStart({ supabaseUrl: "https://abc.supabase.co", origin: "https://epelawa.com", next: "/admin/news" });
    const url = new URL(start.authorizeUrl);
    expect(url.origin + url.pathname).toBe("https://abc.supabase.co/auth/v1/authorize");
    expect(url.searchParams.get("provider")).toBe("google");
    expect(url.searchParams.get("code_challenge_method")).toBe("s256");
    expect(url.searchParams.get("code_challenge")).toBe(await pkceChallenge(start.pending.verifier));
    // RFC 7636 appendix B test vector.
    expect(await pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    const back = new URL(url.searchParams.get("redirect_to") as string);
    expect(back.origin + back.pathname).toBe("https://epelawa.com/admin/auth/google");
    expect(back.searchParams.get("state")).toBe(start.pending.state);
    // The verifier never leaves the server-side cookie.
    expect(start.authorizeUrl).not.toContain(start.pending.verifier);
  });

  it("keeps next inside /admin and drops open redirects", async () => {
    const start = await createAdminOAuthStart({ supabaseUrl: "https://abc.supabase.co", origin: "https://epelawa.com", next: "https://evil.example/admin" });
    expect(start.pending.next.startsWith("/")).toBe(true);
    expect(start.pending.next).not.toContain("evil");
  });

  it("round-trips the pending cookie and rejects expired, tampered or mismatched state", async () => {
    const now = Date.now();
    const start = await createAdminOAuthStart({ supabaseUrl: "https://abc.supabase.co", origin: "https://epelawa.com", next: "/admin", now });
    const read = readAdminOAuthCookie(start.cookieValue, now + 1000);
    expect(read?.state).toBe(start.pending.state);
    expect(readAdminOAuthCookie(start.cookieValue, now + 11 * 60 * 1000)).toBeNull();
    expect(readAdminOAuthCookie("not$valid")).toBeNull();
    expect(oauthStateMatches(start.pending.state, start.pending.state)).toBe(true);
    expect(oauthStateMatches(start.pending.state, start.pending.state.slice(0, -1) + (start.pending.state.endsWith("x") ? "y" : "x"))).toBe(false);
    expect(oauthStateMatches(start.pending.state, null)).toBe(false);
    expect(verifierForReturn(start.pending, start.pending.state)).toBe(start.pending.verifier);
    expect(verifierForReturn(start.pending, "forged")).toBeNull();
    expect(verifierForReturn(null, start.pending.state)).toBeNull();
  });

  it("maps a cancelled consent screen and provider errors", () => {
    expect(adminGoogleReturnIssue(new URLSearchParams("error=access_denied"))).toBe("cancelled");
    expect(adminGoogleReturnIssue(new URLSearchParams("error=server_error"))).toBe("error");
    expect(adminGoogleReturnIssue(new URLSearchParams("code=x&state=y"))).toBeNull();
  });

  it("only returns to trusted hosts", () => {
    expect(trustedAdminOrigin("epelawa.com", "https", "https://epelawa.com")).toBe("https://epelawa.com");
    expect(trustedAdminOrigin("epe-lawa-git-main-epe-lawa.vercel.app", "https", "https://epelawa.com")).toBe("https://epe-lawa-git-main-epe-lawa.vercel.app");
    expect(trustedAdminOrigin("evil.example", "https", "https://epelawa.com")).toBe("https://epelawa.com");
    expect(trustedAdminOrigin("epelawa.com.evil.example", "https", "https://epelawa.com")).toBe("https://epelawa.com");
  });
});

describe("signInAdminWithGoogleCode: Google alone never grants admin", () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  function mockSupabase({ staff, capability }: { staff: boolean; capability: boolean }) {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: string) => {
      const path = new URL(input).pathname + new URL(input).search;
      calls.push(path);
      const json = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response;
      if (path.startsWith("/auth/v1/token?grant_type=pkce")) return json({ access_token: "at", refresh_token: "rt", expires_in: 3600, user: { id: "u1", email: "a@b.co" } });
      if (path === "/auth/v1/user") return json({ id: "u1", email_confirmed_at: "2026-01-01T00:00:00Z" });
      if (path === "/rest/v1/staff_profiles") return json(staff ? [{ user_id: "u1", is_active: true }] : []);
      if (path === "/rest/v1/rpc/has_capability") return json(capability);
      if (path === "/auth/v1/logout") return json({});
      return json({}, false);
    }));
    return calls;
  }

  async function run() {
    vi.stubEnv("SUPABASE_URL", "https://abc.supabase.co");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "sb_publishable_x");
    const { signInAdminWithGoogleCode } = await import("../apps/admin/lib/supabase-access");
    const set: string[] = [];
    const result = await signInAdminWithGoogleCode("code", "verifier", { getAll: () => [], setAll: (c) => { set.push(...c.map((x) => x.name)); } });
    return { result, set };
  }

  it("rejects a Google account with no staff profile and revokes its session", async () => {
    const calls = mockSupabase({ staff: false, capability: false });
    const { result, set } = await run();
    expect(result.allowed).toBe(false);
    expect(result.userId).toBe("u1");
    expect(set).toEqual([]);
    expect(calls).toContain("/auth/v1/logout");
  });

  it("rejects active staff without admin.access", async () => {
    const calls = mockSupabase({ staff: true, capability: false });
    const { result, set } = await run();
    expect(result.allowed).toBe(false);
    expect(set).toEqual([]);
    expect(calls).toContain("/auth/v1/logout");
  });

  it("admits active staff with admin.access and stages the admin cookie", async () => {
    mockSupabase({ staff: true, capability: true });
    const { result, set } = await run();
    expect(result.allowed).toBe(true);
    expect(set).toContain("__Host-epelawa-admin");
  });
});

describe("cross-site guard for /api writes", () => {
  const h = (entries: Record<string, string>) => new Headers(entries);
  it("refuses a cross-origin browser POST and allows same-origin", () => {
    expect(crossSiteApiWrite("POST", "/api/forum/react", h({ host: "epelawa.com", origin: "https://evil.example" }))).toBe(true);
    expect(crossSiteApiWrite("POST", "/api/forum/react", h({ host: "epelawa.com", origin: "https://epelawa.com" }))).toBe(false);
    expect(crossSiteApiWrite("POST", "/api/forum/react", h({ host: "epelawa.com", origin: "null" }))).toBe(true);
    expect(crossSiteApiWrite("POST", "/api/forum/react", h({ host: "epelawa.com", "sec-fetch-site": "cross-site" }))).toBe(true);
    expect(crossSiteApiWrite("POST", "/api/forum/react", h({ host: "epelawa.com" }))).toBe(false);
  });
  it("leaves reads and secret/nonce-authenticated machine endpoints alone", () => {
    expect(crossSiteApiWrite("GET", "/api/search", h({ host: "epelawa.com", origin: "https://evil.example" }))).toBe(false);
    for (const path of ["/api/cron/history", "/api/ai/tick", "/api/push/dispatch", "/api/auth/send-email", "/api/health/email"]) {
      expect(crossSiteApiWrite("POST", path, h({ host: "epelawa.com", origin: "https://supabase.co" }))).toBe(false);
    }
  });
});
