/**
 * Production audit — the map pages. Read-only: the assistant is never asked a
 * question here (that would create conversation data); the pages must simply
 * render, load tiles keylessly, and offer the follow/directions affordances.
 */
import { test, expect } from "@playwright/test";
import { watchPage } from "./helpers";

test("Map AI renders with the live map and keyless tiles", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const problems = watchPage(page);
  await page.goto("/map", { waitUntil: "domcontentloaded", timeout: 60_000 });
  await expect(page.locator(".leaflet-container")).toBeVisible({ timeout: 30_000 });
  const tile = await page
    .waitForResponse(
      (response) => /tile\.openstreetmap\.org|arcgisonline|cartocdn|maptiler/.test(response.url()) && response.status() === 200,
      { timeout: 30_000 },
    )
    .catch(() => null);
  expect(tile, "no map tile loaded — the map would be a grey box").not.toBeNull();
  const tileUrl = tile!.url();
  expect(tileUrl, "tiles must not need a key parameter").not.toMatch(/[?&]key=/);
  await page.waitForTimeout(2_000);
  expect(problems, problems.join("\n")).toEqual([]);
});

test("the map page keeps its from/to chips and locate button", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/map", { waitUntil: "domcontentloaded", timeout: 60_000 });
  // Unset chips read "Choose where you are…", set ones read "From: …" / "To: …".
  await expect(page.getByRole("button", { name: /from: |choose where you are(?! going)/i }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /to: |choose where you are going/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /use my location|show my location/i })).toBeVisible();
});

test("Map AI works on a phone-sized screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/map", { waitUntil: "domcontentloaded", timeout: 60_000 });
  await expect(page.locator(".leaflet-container")).toBeVisible({ timeout: 30_000 });
  const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("the contribute page renders its place search and correction form", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/map/contribute", { waitUntil: "domcontentloaded", timeout: 60_000 });
  await expect(page.locator("#map-query")).toBeVisible();
  await expect(page.getByRole("search")).toBeVisible();
});
