import { expect, test } from "@playwright/test";
import { buildOfflineArticleHtml } from "../../apps/main/lib/offline-article-copy.mjs";

// Browser-local, synthetic text only. No account, published record or production
// cache is changed. The online tombstone is a synthetic intercepted response.
const STORY = "/news/offline-worker-browser-fixture";
const CACHE = "epelawa-offline-stories-v1";

test("explicitly saved text works offline, but an online removal prevents its later return", async ({ page, context }) => {
  await page.goto("/contact");
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const html = buildOfflineArticleHtml({
    slug: "offline-worker-browser-fixture", title: "Synthetic saved browser story", summary: "Isolated test content only.",
    publishedAt: "2026-11-26T12:00:00Z", author: "Browser fixture", category: "Test", sourceUrl: new URL(STORY, page.url()).href,
  }, "Readable synthetic text saved explicitly for this browser test.");
  await page.evaluate(async ({ cacheName, path, html }) => {
    const cache = await caches.open(cacheName);
    await cache.put(path, new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'" } }));
  }, { cacheName: CACHE, path: STORY, html });

  await context.setOffline(true);
  const saved = await page.goto(STORY);
  expect(saved?.fromServiceWorker()).toBe(true);
  await expect(page.getByRole("heading", { name: "Synthetic saved browser story" })).toBeVisible();
  await expect(page.getByText("EPE LAWA · OFFLINE COPY")).toBeVisible();
  await expect(page.getByText("Readable synthetic text saved explicitly for this browser test.")).toBeVisible();

  await context.setOffline(false);
  // Intercept the worker's network fetch so this does not depend on a configured
  // database (a provider outage is correctly a 5xx, not an authoritative removal).
  await context.route(`**${STORY}`, (route) => route.fulfill({ status: 404, contentType: "text/plain", body: "Synthetic story removal" }));
  const removed = await page.goto(STORY);
  expect(removed?.status()).toBe(404);
  expect(await page.evaluate(async ({ cacheName, path }) => Boolean(await caches.match(path, { cacheName })), { cacheName: CACHE, path: STORY })).toBe(false);

  await context.unroute(`**${STORY}`);
  await context.setOffline(true);
  const absent = await page.goto(STORY);
  expect(absent?.status()).toBe(503);
  await expect(page.getByRole("heading", { name: "This story is unavailable offline." })).toBeVisible();
  await expect(page.getByText("Synthetic saved browser story", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Try again" })).toBeVisible();
});
