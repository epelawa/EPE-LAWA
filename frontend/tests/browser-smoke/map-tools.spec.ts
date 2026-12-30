import { expect, test } from "@playwright/test";

for (const width of [320, 375, 768, 1024, 1440]) {
  test(`clean map and direct saved-place tools at ${width}px`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => {
      localStorage.setItem("epelawa_cookie_consent", "true");
      localStorage.setItem("epelawa-push-onboarding", "dismissed");
      localStorage.setItem("epelawa_map_lowdata", "0");
      localStorage.setItem("epelawa_map_hidden", "0");
    });
    let aiCalls = 0;
    await page.route("**/api/map/assistant", async (route) => { aiCalls++; await route.abort(); });
    // No provider calls: a transparent synthetic tile is enough to exercise Leaflet interactions.
    await page.route((url) => url.protocol === "https:" && ["tile.openstreetmap.org", "server.arcgisonline.com"].includes(url.hostname), (route) => route.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=", "base64") }));
    await page.goto("/map");
    await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible({ timeout: 60_000 });
    await expect(page.getByRole("textbox", { name: "Ask about a road, market or landmark in Epe" })).toHaveValue("");
    await expect(page.getByText("Try asking", { exact: true })).toHaveCount(0);
    await expect(page.getByText("10 cool things to try", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Map tools", exact: true }).click();
    await page.getByRole("button", { name: "Places & coordinates", exact: true }).click();
    const form = page.getByRole("form", { name: "Select map coordinates" });
    await form.getByLabel("Place name", { exact: true }).fill("Synthetic chosen point");
    await form.getByLabel("Latitude", { exact: true }).fill("6.58");
    await form.getByLabel("Longitude", { exact: true }).fill("3.98");
    await form.getByRole("button", { name: "Show coordinates" }).click();
    await expect(page.getByRole("group", { name: "Selected map place" })).toContainText("Synthetic chosen point");
    await page.getByRole("button", { name: "Save with this name" }).click();
    await expect(page.getByRole("list", { name: "Saved places" })).toContainText("Synthetic chosen point");
    await expect.poll(() => aiCalls).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    // A selected point becomes a destination only after this explicit action.
    await page.getByRole("group", { name: "Selected map place" }).getByRole("button", { name: "Route here", exact: true }).click();
    await expect(page.getByRole("button", { name: "To: Synthetic chosen point. Change" })).toBeVisible();
    await expect.poll(() => aiCalls).toBe(0);
    if (width === 1440) {
      await page.getByRole("button", { name: "Enter fullscreen", exact: true }).click();
      await expect(page.getByRole("button", { name: "Exit fullscreen", exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Exit fullscreen", exact: true }).click();
    }
  });
}
