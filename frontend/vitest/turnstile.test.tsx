import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "../apps/main/lib/turnstile";
import TurnstileField from "../apps/main/components/turnstile-field";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("turnstile verification", () => {
  it("stays off without a secret and never contacts the verifier", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");

    const form = new FormData();
    form.set("cf-turnstile-response", "some-token");
    expect(await verifyTurnstile(form, "newsletter")).toBe("off");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects missing tokens and passes only success + matching action + approved hostname", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "test-secret");
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    const halfConfigured = new FormData();
    halfConfigured.set("cf-turnstile-response", "t");
    expect(await verifyTurnstile(halfConfigured, "newsletter")).toBe("off"); // no widget can render → don't block
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
    vi.stubEnv("TURNSTILE_HOSTNAMES", "epelawa.com,www.epelawa.com");
    const reply = (body: object) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    const fetchSpy = vi.fn()
      .mockResolvedValueOnce(reply({ success: true, action: "newsletter", hostname: "epelawa.com" }))
      .mockResolvedValueOnce(reply({ success: false, "error-codes": ["timeout-or-duplicate"] })) // replayed token
      .mockResolvedValueOnce(reply({ success: true }))                                              // no action/hostname
      .mockResolvedValueOnce(reply({ success: true, action: "support", hostname: "epelawa.com" }))   // other surface
      .mockResolvedValueOnce(reply({ success: true, action: "newsletter", hostname: "evil.example" }));
    vi.stubGlobal("fetch", fetchSpy);

    expect(await verifyTurnstile(new FormData(), "newsletter")).toBe("fail");
    expect(fetchSpy).not.toHaveBeenCalled();

    const passing = new FormData();
    passing.set("cf-turnstile-response", "good-token");
    expect(await verifyTurnstile(passing, "newsletter")).toBe("pass");
    expect(await verifyTurnstile(passing, "newsletter")).toBe("fail");
    expect(await verifyTurnstile(passing, "newsletter")).toBe("fail");
    expect(await verifyTurnstile(passing, "newsletter")).toBe("fail");
    expect(await verifyTurnstile(passing, "newsletter")).toBe("fail");

    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    const sent = new URLSearchParams(String(init.body));
    expect(sent.get("response")).toBe("good-token");
    expect(sent.get("secret")).toBe("test-secret");

    const oversized = new FormData();
    oversized.set("cf-turnstile-response", "x".repeat(2049));
    expect(await verifyTurnstile(oversized, "newsletter")).toBe("fail");
    expect(fetchSpy).toHaveBeenCalledTimes(5);
  });
});

describe("turnstile widget", () => {
  it("renders nothing without a site key", () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    expect(renderToStaticMarkup(<TurnstileField action="newsletter" />)).toBe("");
  });

  it("mounts a container and hidden response input when configured", () => {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
    const markup = renderToStaticMarkup(<TurnstileField compact action="newsletter" />);
    expect(markup).toContain("cf-turnstile-response");
    expect(markup).not.toContain("site-key");
  });
});
