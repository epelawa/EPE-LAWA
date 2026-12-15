/**
 * Production audit — the defensive checks: security headers, cache policy and
 * cookie hygiene, as the site actually serves them today.
 */
import { test, expect } from "@playwright/test";

const site = process.env.PROD_BASE_URL ?? "https://epelawa.com";

function header(response: { headersArray: () => { name: string; value: string }[] }, name: string): string | undefined {
  return response.headersArray().find((entry) => entry.name.toLowerCase() === name)?.value;
}

test("every page sends the security headers", async ({ request }) => {
  const response = await request.get("/", { timeout: 30_000 });
  expect(header(response, "x-content-type-options"), "X-Content-Type-Options").toBe("nosniff");
  expect(header(response, "x-frame-options"), "X-Frame-Options").toBe("DENY");
  expect(header(response, "referrer-policy"), "Referrer-Policy").toBe("strict-origin-when-cross-origin");
  expect(header(response, "strict-transport-security"), "HSTS").toContain("max-age=63072000");
  expect(header(response, "cross-origin-opener-policy"), "COOP").toContain("same-origin");
  expect(header(response, "x-permitted-cross-domain-policies"), "X-Permitted-Cross-Domain-Policies").toBe("none");
  const permissions = header(response, "permissions-policy");
  expect(permissions, "Permissions-Policy must allow the map's geolocation").toContain("geolocation=(self)");
});

test("the same headers reach deep routes", async ({ request }) => {
  for (const path of ["/news", "/map", "/admin/login"]) {
    const response = await request.get(path, { timeout: 30_000 });
    expect(header(response, "x-frame-options"), `${path} X-Frame-Options`).toBe("DENY");
    expect(header(response, "x-content-type-options"), `${path} X-Content-Type-Options`).toBe("nosniff");
  }
});

test("admin pages are never cacheable", async ({ request }) => {
  const response = await request.get("/admin/login", { timeout: 30_000 });
  const cacheControl = (header(response, "cache-control") ?? "").toLowerCase();
  expect(cacheControl, "admin pages must be no-store").toContain("no-store");
  expect(cacheControl).not.toMatch(/s-maxage=\d+/);
});

test("cookies are always Secure and HttpOnly", async ({ request }) => {
  const response = await request.get("/admin/login", { timeout: 30_000 });
  const cookies = response.headersArray().filter((entry) => entry.name.toLowerCase() === "set-cookie");
  for (const cookie of cookies) {
    expect(cookie.value, `cookie without Secure: ${cookie.value}`).toMatch(/[Ss]ecure/);
    expect(cookie.value, `cookie without HttpOnly: ${cookie.value.split(";")[0]}`).toMatch(/[Hh]ttp[Oo]nly/);
  }
});

test("fonts cache immutably", async ({ request, baseURL }) => {
  const home = await request.get("/", { timeout: 30_000 });
  const html = await home.text();
  const font = html.match(/\/fonts\/[a-z0-9._/-]+\.(?:woff2?|ttf|otf)/i)?.[0];
  test.skip(!font, "no self-hosted font referenced on the home page right now");
  const response = await request.get(font!, { timeout: 30_000 });
  expect(response.status()).toBe(200);
  expect((header(response, "cache-control") ?? "").toLowerCase()).toContain("immutable");
});

test("plain http is redirected to https", async ({ request }) => {
  const httpUrl = new URL(site);
  httpUrl.protocol = "http:";
  const response = await request.get(httpUrl.toString(), { maxRedirects: 0, timeout: 30_000 });
  expect([301, 302, 307, 308]).toContain(response.status());
});

test("the site URL used by the audit is reachable", async ({ request }) => {
  const response = await request.get("/", { timeout: 30_000 });
  expect(response.status()).toBe(200);
});
