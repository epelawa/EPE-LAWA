/**
 * Production audit — every public route at every supported width.
 * Read-only: navigation and observation only, no form submissions.
 */
import { test, expect } from "@playwright/test";
import { PUBLIC_ROUTES, VIEWPORTS, DEEP_PAGES, watchPage, horizontalOverflow } from "./helpers";

for (const route of PUBLIC_ROUTES) {
  for (const viewport of VIEWPORTS) {
    test(`route ${route} at ${viewport.name}px`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const problems = watchPage(page);
      const response = await page.goto(route, { waitUntil: "domcontentloaded", timeout: 60_000 });
      expect(response, `${route} did not respond`).not.toBeNull();
      // A gated page may bounce to sign-in; what must never happen is a 4xx/5xx
      // the visitor can see (404, 500) or a dead redirect.
      const status = response!.status();
      expect(
        status,
        `${route} answered ${status} (landed on ${page.url()})`,
      ).toBeLessThan(400);

      await expect.poll(() => page.title(), { timeout: 15_000 }).not.toEqual("");
      await page.waitForLoadState("load", { timeout: 30_000 }).catch(() => undefined);

      const overflow = await horizontalOverflow(page);
      expect(
        overflow,
        `${route} scrolls sideways by ${overflow}px at ${viewport.width}px`,
      ).toBeLessThanOrEqual(1);

      await page.waitForTimeout(2_000);
      expect(problems, problems.join("\n")).toEqual([]);
    });
  }
}

for (const route of DEEP_PAGES) {
  test(`images load on ${route}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(route, { waitUntil: "load", timeout: 60_000 });
    // Walk the page so lazy images get their chance, as a reader would.
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 600) {
        window.scrollTo(0, y);
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    });
    await page.waitForTimeout(3_000);
    const broken = await page.evaluate(() =>
      Array.from(document.images)
        .filter((image) => image.complete && image.currentSrc && image.naturalWidth === 0)
        .map((image) => image.currentSrc),
    );
    expect(broken, `images that failed on ${route}:\n${broken.join("\n")}`).toEqual([]);
  });
}

test("news article links resolve", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/news", { waitUntil: "domcontentloaded", timeout: 60_000 });
  const links = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href^="/news/"]'))
      .map((a) => a.getAttribute("href") ?? "")
      .filter((href) => href !== "/news" && href.length > "/news/".length),
  );
  const unique = Array.from(new Set(links)).slice(0, 5);
  test.skip(unique.length === 0, "no article links on the news page right now");
  for (const href of unique) {
    const response = await page.request.get(href, { maxRedirects: 2 });
    expect(response.status(), `article ${href}`).toBeLessThan(400);
  }
});
