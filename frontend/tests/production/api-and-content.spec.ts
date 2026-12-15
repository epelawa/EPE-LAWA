/**
 * Production audit — APIs, feeds and error pages, straight over HTTP.
 * Read-only GETs; POST-ing to any endpoint is out of scope by design.
 */
import { test, expect } from "@playwright/test";

const EXPECTED_OK = [
  { path: "/api/health", note: "liveness probe" },
  { path: "/api/search?q=epe", note: "site search" },
  { path: "/api/radio/schedule.ics", note: "radio calendar feed" },
  { path: "/robots.txt", note: "crawler rules" },
  { path: "/sitemap.xml", note: "sitemap" },
  { path: "/news-sitemap.xml", note: "news sitemap" },
  { path: "/feed.xml", note: "rss feed" },
  { path: "/llms.txt", note: "llms manifest" },
] as const;

for (const { path, note } of EXPECTED_OK) {
  test(`GET ${path} (${note})`, async ({ request }) => {
    const response = await request.get(path, { timeout: 30_000 });
    expect(response.status(), `${path} answered ${response.status()}`).toBe(200);
    const body = await response.text();
    expect(body.trim().length, `${path} returned an empty body`).toBeGreaterThan(0);
    if (path.endsWith(".xml")) expect(body).toMatch(/<\?xml|<urlset|<rss|<feed/i);
    if (path === "/robots.txt") expect(body).toMatch(/user-agent|sitemap|disallow/i);
  });
}

test("GET /api/events/calendar.ics does not error", async ({ request }) => {
  const response = await request.get("/api/events/calendar.ics", { timeout: 30_000 });
  expect(response.status()).toBeLessThan(500);
});

test("GET /news/… sitemap lists real articles", async ({ request }) => {
  const response = await request.get("/news-sitemap.xml", { timeout: 30_000 });
  const body = await response.text();
  if (!/<loc>/.test(body)) test.skip(true, "no articles in the news sitemap right now");
  expect(body).toContain("https://");
});

test("unknown pages answer 404 with the real shell", async ({ page }) => {
  const response = await page.goto("/this-page-should-never-exist-audit", { waitUntil: "domcontentloaded", timeout: 60_000 });
  expect(response!.status()).toBe(404);
  await expect(page.locator("a")).not.toHaveCount(0);
});

test("health payload carries only its fixed fields", async ({ request }) => {
  const response = await request.get("/api/health", { timeout: 30_000 });
  const payload = await response.json() as Record<string, unknown>;
  expect(Object.keys(payload).sort()).toEqual(["status", "timestamp", "uptimeSeconds"]);
  expect(payload.status).toBe("ok");
});
