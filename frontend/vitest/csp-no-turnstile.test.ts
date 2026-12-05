import { describe, expect, it } from "vitest";
import { contentSecurityPolicy as adminPolicy } from "../apps/admin/lib/csp";
import { contentSecurityPolicy as mainPolicy } from "../apps/main/lib/csp";

const directive = (policy: string, name: string) => policy.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? "";

describe("CSP after the owner removed Cloudflare Turnstile", () => {
  it("never allows the Turnstile origin, in either app", () => {
    for (const policy of [adminPolicy("abc"), mainPolicy("abc")]) expect(policy).not.toContain("challenges.cloudflare.com");
  });
  it("keeps the map frames each app needs", () => {
    expect(directive(adminPolicy("abc"), "frame-src")).toBe("frame-src https://www.openstreetmap.org https://*.cloudflarestream.com");
    // Google map previews plus the Cloudflare Stream player used by /live.
    expect(directive(mainPolicy("abc"), "frame-src")).toBe("frame-src https://www.google.com https://maps.google.com https://*.cloudflarestream.com");
    expect(directive(adminPolicy("abc"), "worker-src")).toBe("worker-src 'self'");
  });
  it("lets the Live studio reach Cloudflare Stream (WHIP + tus upload) and nothing broader", () => {
    for (const policy of [adminPolicy("abc"), mainPolicy("abc")]) {
      const connect = directive(policy, "connect-src");
      expect(connect).toContain("https://*.cloudflarestream.com");
      expect(connect).toContain("https://upload.videodelivery.net");
      expect(connect).not.toMatch(/(^|\s)(https:|\*)(\s|$)/);
    }
  });
});
