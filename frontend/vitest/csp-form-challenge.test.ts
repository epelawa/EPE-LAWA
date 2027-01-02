import { describe, expect, it } from "vitest";
import { contentSecurityPolicy as adminPolicy } from "../apps/admin/lib/csp";
import { publicContentSecurityPolicy, contentSecurityPolicy as mainPolicy } from "../apps/main/lib/csp";

const directive = (policy: string, name: string) => policy.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? "";

describe("CSP with scoped public-form Turnstile", () => {
  it("allows the challenge only in main app policy, without weakening admin scripts", () => {
    expect(adminPolicy("abc")).not.toContain("challenges.cloudflare.com");
    for (const policy of [mainPolicy("abc"), mainPolicy(null), publicContentSecurityPolicy()]) {
      expect(directive(policy, "frame-src")).toContain("https://challenges.cloudflare.com");
      expect(directive(policy, "connect-src")).toContain("https://challenges.cloudflare.com");
    }
    expect(directive(mainPolicy("abc"), "script-src")).toContain("'strict-dynamic'");
    expect(directive(publicContentSecurityPolicy(), "script-src")).toContain("https://challenges.cloudflare.com");
  });
  it("keeps the map frames each app needs", () => {
    expect(directive(adminPolicy("abc"), "frame-src")).toBe("frame-src https://www.openstreetmap.org https://*.cloudflarestream.com");
    // Google map previews, Cloudflare Stream, and approved managed-video providers.
    expect(directive(mainPolicy("abc"), "frame-src")).toBe("frame-src https://challenges.cloudflare.com https://www.google.com https://maps.google.com https://*.cloudflarestream.com https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com");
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
