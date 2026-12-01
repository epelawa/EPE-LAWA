import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { judgeSiteverify, turnstileHostnames } from "../apps/main/lib/turnstile";
import { TURNSTILE_ACTIONS } from "../apps/main/lib/turnstile-actions";

const hosts = new Set(["epelawa.com", "www.epelawa.com"]);
const ok = { success: true, action: "newsletter", hostname: "epelawa.com" };

describe("canonical Turnstile siteverify decision", () => {
  it("passes only success + matching action + approved hostname", () => {
    expect(judgeSiteverify(ok, "newsletter", hosts)).toBe("pass");
    expect(judgeSiteverify({ ...ok, hostname: "WWW.EPELAWA.COM" }, "newsletter", hosts)).toBe("pass");
  });
  it("rejects failure, a token solved for another surface, foreign hosts and junk", () => {
    expect(judgeSiteverify({ ...ok, success: false }, "newsletter", hosts)).toBe("fail");
    expect(judgeSiteverify({ ...ok, success: "true" }, "newsletter", hosts)).toBe("fail");
    expect(judgeSiteverify(ok, "member_signin", hosts)).toBe("fail");
    expect(judgeSiteverify({ ...ok, hostname: "evil.example" }, "newsletter", hosts)).toBe("fail");
    expect(judgeSiteverify({ ...ok, hostname: undefined }, "newsletter", hosts)).toBe("fail");
    expect(judgeSiteverify(ok, "newsletter", new Set())).toBe("fail");
    expect(judgeSiteverify(null, "newsletter", hosts)).toBe("fail");
    expect(judgeSiteverify([ok], "newsletter", hosts)).toBe("fail");
  });
});

describe("Turnstile hostname allowlist", () => {
  it("uses TURNSTILE_HOSTNAMES and never allows localhost in production", () => {
    const prod = turnstileHostnames({ TURNSTILE_HOSTNAMES: "epelawa.com, www.epelawa.com,localhost", VERCEL_ENV: "production", NODE_ENV: "production" } as NodeJS.ProcessEnv);
    expect([...prod].sort()).toEqual(["epelawa.com", "www.epelawa.com"]);
  });
  it("falls back to the site host and its www twin; local hosts only outside production", () => {
    const prod = turnstileHostnames({ VERCEL_ENV: "production", NODE_ENV: "production" } as NodeJS.ProcessEnv);
    expect(prod.has("localhost")).toBe(false);
    expect(prod.size).toBe(2);
    const dev = turnstileHostnames({ NODE_ENV: "development" } as NodeJS.ProcessEnv);
    expect(dev.has("localhost")).toBe(true);
  });
});

describe("Turnstile wiring", () => {
  it("action names follow Cloudflare's rule (1–32 chars, letters, digits, _ or -) and are unique", () => {
    for (const action of TURNSTILE_ACTIONS) expect(action).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
    expect(new Set(TURNSTILE_ACTIONS).size).toBe(TURNSTILE_ACTIONS.length);
  });
  it("the widget passes the action, resets after each submit and does not inject a duplicate field", () => {
    const field = readFileSync(new URL("../apps/main/components/turnstile-field.tsx", import.meta.url), "utf8");
    expect(field).toMatch(/\baction,\s/);
    expect(field).toContain("window.turnstile.reset(widgetId.current)");
    expect(field).toContain("window.turnstile.remove(widgetId.current)");
    expect(field).toContain('"response-field": false');
  });
  it("siteverify sends remoteip, caps the token at 2048 and times out at 10 s", () => {
    const lib = readFileSync(new URL("../apps/main/lib/turnstile.ts", import.meta.url), "utf8");
    expect(lib).toContain('body.set("remoteip", ip)');
    expect(lib).toContain("MAX_TOKEN = 2048");
    expect(lib).toContain("AbortSignal.timeout(10_000)");
  });
});
