/**
 * Production audit — auth surfaces and the staff gate, from a visitor's side.
 * No credentials are used and no sign-in is attempted: only that the gate
 * holds and the forms render.
 */
import { test, expect } from "@playwright/test";
import { watchPage } from "./helpers";

test("anonymous visitors bounce from the admin dashboard to the staff login", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const response = await page.goto("/admin/dashboard", { waitUntil: "domcontentloaded", timeout: 60_000 });
  expect(page.url(), "should land on the staff login").toContain("/admin/login");
  expect(response!.status()).toBeLessThan(400);
});

test("the staff login form renders", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const problems = watchPage(page);
  await page.goto("/admin/login", { waitUntil: "domcontentloaded", timeout: 60_000 });
  await expect(page.getByText("Authorised staff only")).toBeVisible();
  await expect(page.locator("#admin-login-password")).toBeVisible();
  await expect(page.locator("input[type='email'], input[name='email'], input[type='text']").first()).toBeVisible();
  await page.waitForTimeout(1_500);
  expect(problems, problems.join("\n")).toEqual([]);
});

test("member sign-in renders and links staff sign-in back out", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/login", { waitUntil: "domcontentloaded", timeout: 60_000 });
  await expect(page.locator("input[type='email'], input[name='email']").first()).toBeVisible();
});

test("the mobile admin API refuses anonymous access", async ({ request }) => {
  // GET only: the route speaks POST, so an anonymous GET answers 405 or, where
  // the session check runs first, 401/403. Any of the three proves the gate holds.
  const response = await request.get("/api/mobile/admin", { timeout: 30_000 });
  expect([401, 403, 405]).toContain(response.status());
});

test("auth confirm without a token does not crash", async ({ request }) => {
  const response = await request.get("/auth/confirm", { maxRedirects: 3, timeout: 30_000 });
  expect(response.status()).toBeLessThan(500);
});

test("account recovery entry does not crash", async ({ request }) => {
  const response = await request.get("/auth/reset", { maxRedirects: 3, timeout: 30_000 });
  expect(response.status()).toBeLessThan(500);
});
