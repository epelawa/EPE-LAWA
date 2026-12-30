import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyFormChallenge } from "../apps/main/lib/form-challenge";
const network = vi.fn();
const good = (extra = {}) => ({ success: true, hostname: "epelawa.com", action: "enquiry", challenge_ts: new Date().toISOString(), ...extra });
beforeEach(() => {
  vi.stubGlobal("fetch", network); network.mockReset();
  vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("VERCEL", "1");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "synthetic-server-secret");
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "synthetic-public-key");
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://epelawa.com");
  network.mockResolvedValue({ ok: true, json: async () => good() });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
describe("server verified form challenges", () => {
  it.each([null, "", " ", "x".repeat(2049)])("refuses missing or oversized tokens without HTTP", async (token) => {
    expect((await verifyFormChallenge(token, "enquiry")).ok).toBe(false); expect(network).not.toHaveBeenCalled();
  });
  it.each(["TURNSTILE_SECRET_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY"])("fails closed with missing %s", async (key) => {
    vi.stubEnv(key, ""); expect((await verifyFormChallenge("token", "enquiry")).ok).toBe(false); expect(network).not.toHaveBeenCalled();
  });
  it.each(["", "http://epelawa.com", "https://epelawa.com/path", "https://user@epelawa.com", "https://epelawa.com?x=1"])("requires an explicit canonical HTTPS origin: %s", async (url) => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", url); expect((await verifyFormChallenge("token", "enquiry")).ok).toBe(false); expect(network).not.toHaveBeenCalled();
  });
  it("posts once to the fixed verification endpoint, without cookies or cache", async () => {
    expect(await verifyFormChallenge("token", "enquiry")).toEqual({ ok: true });
    expect(network).toHaveBeenCalledTimes(1);
    const [url, request] = network.mock.calls[0];
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(request).toMatchObject({ method: "POST", redirect: "error", cache: "no-store", credentials: "omit" });
    expect(request.body.get("secret")).toBe("synthetic-server-secret"); expect(request.body.get("response")).toBe("token");
    expect(request.body.has("remoteip")).toBe(false);
  });
  it.each([
    { success: false }, { success: "true" }, { hostname: "other.invalid" }, { hostname: "epelawa.com.attacker.invalid" },
    { action: "support_open" }, { challenge_ts: "not-a-date" },
    { challenge_ts: new Date(Date.now() - 301_000).toISOString() }, { challenge_ts: new Date(Date.now() + 60_000).toISOString() },
  ])("refuses unsuccessful, replayed, wrong-context or expired verification: %j", async (extra) => {
    network.mockResolvedValue({ ok: true, json: async () => good(extra) });
    expect((await verifyFormChallenge("token", "enquiry")).ok).toBe(false);
  });
  it.each(["support_open", "support_find"] as const)("binds verification to %s", async (action) => {
    network.mockResolvedValue({ ok: true, json: async () => good({ action }) });
    expect((await verifyFormChallenge("token", action)).ok).toBe(true);
  });
  it("does not retry provider refusal or invalid JSON", async () => {
    network.mockResolvedValueOnce({ ok: false }); expect((await verifyFormChallenge("token", "enquiry")).ok).toBe(false);
    network.mockResolvedValueOnce({ ok: true, json: async () => { throw new Error("bad JSON"); } });
    expect((await verifyFormChallenge("token", "enquiry")).ok).toBe(false); expect(network).toHaveBeenCalledTimes(2);
  });
  it("has a hard deadline even if fetch ignores abort", async () => {
    vi.useFakeTimers(); network.mockImplementation(() => new Promise(() => {}));
    const pending = verifyFormChallenge("token", "enquiry");
    await vi.advanceTimersByTimeAsync(5001); expect((await pending).ok).toBe(false);
    expect(network.mock.calls[0][1].signal.aborted).toBe(true); expect(network).toHaveBeenCalledTimes(1);
  });
  it("exempts only unconfigured local development", async () => {
    vi.stubEnv("NODE_ENV", "development"); vi.stubEnv("VERCEL", "");
    vi.stubEnv("TURNSTILE_SECRET_KEY", ""); vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    expect((await verifyFormChallenge(null, "enquiry")).ok).toBe(true);
    vi.stubEnv("VERCEL", "1"); expect((await verifyFormChallenge(null, "enquiry")).ok).toBe(false);
  });
});
