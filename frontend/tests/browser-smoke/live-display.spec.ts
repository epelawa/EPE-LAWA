import { expect, test } from "@playwright/test";

test("viewer live-only fullscreen supports portrait, landscape and rotation", async ({ page, request }) => {
  test.setTimeout(90_000);
  const mode = await request.post("http://localhost:54321/__smoke__/mode", { data: { mode: "live" } });
  expect(mode.ok()).toBe(true);
  try {
    await page.addInitScript(() => { localStorage.setItem("epelawa_cookie_consent", "true"); localStorage.setItem("epelawa-push-onboarding", "dismissed"); });
    await page.route((url) => url.protocol === "https:" && url.hostname.endsWith(".cloudflarestream.com"), (route) => route.abort());
    await page.goto("/live");
    await expect(page.getByRole("button", { name: "Watch live", exact: false })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Watch again", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Past shows", exact: false })).toHaveCount(0);
    await page.getByRole("button", { name: "Watch live", exact: false }).click();
    await expect(page.locator("video")).toBeAttached();
    await page.getByRole("button", { name: "Enter landscape fullscreen" }).click();
    await expect(page.getByRole("button", { name: "Exit fullscreen", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Rotate video 90 degrees" }).click();
    await expect(page.locator('[data-rotation="90"]')).toBeVisible();
    await page.getByRole("button", { name: "Enter portrait fullscreen" }).click();
    await expect(page.locator('[data-layout="portrait"]')).toBeVisible();
    await page.getByRole("button", { name: "Exit fullscreen", exact: true }).click();
    for (const width of [320, 375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByRole("button", { name: "Enter landscape fullscreen" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
  } finally { await request.post("http://localhost:54321/__smoke__/mode", { data: { mode: "empty" } }); }
});
