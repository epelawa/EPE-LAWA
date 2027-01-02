import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

const fixtureURL = `http://localhost:${process.env.SMOKE_FIXTURE_PORT ?? "54321"}`;
const fixtureDataURL = "https://localhost:54322";
const appOrigin = new URL(process.env.SMOKE_BASE_URL ?? "http://127.0.0.1:3100").origin;
const authCookieName = "sb-localhost-auth-token";
const fixtureAccessToken = "browser-smoke-access-token";
const fixtureSession = {
  access_token: fixtureAccessToken,
  refresh_token: "browser-smoke-refresh-token",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user: {
    id: "00000000-0000-4000-8000-000000000001",
    aud: "authenticated",
    role: "authenticated",
    email: "browser-smoke@example.invalid",
    email_confirmed_at: "2026-01-01T00:00:00.000Z",
    user_metadata: { display_name: "Aderonke Smoke" },
    app_metadata: { provider: "email", providers: ["email"] },
  },
};

type FixtureMode = "empty" | "error" | "stories" | "ranking";

async function setFixtureMode(request: APIRequestContext, mode: FixtureMode) {
  const response = await request.post(`${fixtureURL}/__smoke__/mode`, { data: { mode } });
  expect(response.ok(), `local fixture should accept mode ${mode}`).toBeTruthy();
}

async function signIn(page: Page) {
  await page.context().addCookies([{
    name: authCookieName,
    value: `base64-${Buffer.from(JSON.stringify(fixtureSession)).toString("base64url")}`,
    url: appOrigin,
    // Like a real sign-in: @supabase/ssr writes this cookie readable by the page (httpOnly false),
    // which cached public pages rely on to show member controls in the browser.
    httpOnly: false,
    sameSite: "Lax",
  }]);
}

function dashboardNavigation(page: Page) {
  return (page.viewportSize()?.width ?? 1280) <= 767
    ? page.getByRole("navigation", { name: "Mobile primary navigation" })
    : page.getByRole("navigation", { name: "Member dashboard" });
}

async function expectActiveTab(page: Page, name: string) {
  const tabs = dashboardNavigation(page);
  await expect(tabs.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
  await expect(tabs.locator('a[aria-current="page"]')).toHaveCount(1);
}

async function expectLocalSupabaseOnly(page: Page) {
  const requests = await page.evaluate(() => performance.getEntriesByType("resource").map((entry) => entry.name));
  for (const requestURL of requests.filter((value) => value.includes("/auth/v1/") || value.includes("/rest/v1/"))) {
    expect(new URL(requestURL).origin, `Supabase request must use the local fixture: ${requestURL}`).toBe(fixtureDataURL);
  }
}

async function limitToLocalOrigins(page: Page) {
  await page.route("**/*", async (route) => {
    const requestURL = new URL(route.request().url());
    if (requestURL.origin !== appOrigin && requestURL.origin !== fixtureDataURL) {
      await route.abort();
      return;
    }
    await route.continue();
  });
}

test("member services live in the compact menu", async ({ page, request }) => {
  await setFixtureMode(request, "empty");
  await page.setViewportSize({ width: 320, height: 800 });
  await signIn(page);
  await page.goto("/dashboard?tab=home");
  await expect(page.getByRole("heading", { name: "Everything from your account, in one place" })).toHaveCount(0);
  await page.getByRole("button", { name: "Open member menu" }).click();
  const menu = page.getByRole("dialog", { name: "Your EPE LAWA" });
  const services = menu.getByRole("navigation", { name: "Member services" });
  for (const [name, href] of [["Village Square", "/forum"], ["Explore EPE LAWA", "/"]]) {
    await expect(services.getByRole("link", { name: new RegExp(name) })).toHaveAttribute("href", href);
  }
  await page.keyboard.press("Escape");
  await expect(menu).not.toBeVisible();
});

test("signed-in dashboard keeps honest empty views and one responsive tab bar", async ({ page, request }, testInfo) => {
  test.setTimeout(90_000);
  await setFixtureMode(request, "empty");
  await page.setViewportSize({ width: 1280, height: 900 });
  await limitToLocalOrigins(page);
  await signIn(page);
  await page.goto("/dashboard?tab=home");

  await expect(page).toHaveURL(/\/dashboard\?tab=home$/);
  await expect(page.getByRole("heading", { level: 1, name: "Breaking News" })).toBeVisible();
  await expectActiveTab(page, "Home");
  await expect(page.getByRole("heading", { name: "Breaking News" })).toBeVisible();
  await expect(page.getByText("There are no active breaking stories right now.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recommendations" })).toBeVisible();
  await expect(page.getByText("No other recent published stories are available to recommend yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();

  await dashboardNavigation(page).getByRole("link", { name: "Discover", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\?tab=discover$/);
  await expectActiveTab(page, "Discover");
  await expect(page.getByRole("heading", { level: 1, name: "Discover" })).toBeVisible();
  await expect(page.getByText("No stories published yet")).toBeVisible();
  await page.getByLabel("Search stories, topics and authors").fill("nonexistent fixture title");
  await page.getByRole("button", { name: "Search stories" }).click();
  await expect(page).toHaveURL(/tab=discover&q=nonexistent\+fixture\+title/);
  await expect(page.getByRole("heading", { name: "No matching published stories" })).toBeVisible();

  await dashboardNavigation(page).getByRole("link", { name: "Notifications", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\?tab=notifications$/);
  await expectActiveTab(page, "Notifications");
  await expect(page.getByRole("heading", { name: "Your notifications" })).toBeVisible();

  await page.getByRole("link", { name: "Saved", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\?tab=saved$/);
  await expectActiveTab(page, "Saved");
  await expect(page.getByRole("heading", { level: 1, name: "Your reading list" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nothing saved yet" })).toBeVisible();
  await expect(page.getByText("Stories you save with the bookmark control")).toBeVisible();

  await dashboardNavigation(page).getByRole("link", { name: "Profile", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\?tab=profile$/);
  await expectActiveTab(page, "Profile");
  await expect(page.getByRole("heading", { name: "Public profile" })).toBeVisible();
  await expect(page.getByLabel("Display name")).toHaveValue("Aderonke Smoke");
  await expect(page.getByLabel("Handle")).toHaveValue("aderonke_smoke");
  await expect(page.getByRole("button", { name: "Save profile" })).toBeVisible();

  await page.goto("/dashboard?tab=not-a-real-tab");
  await expect(page).toHaveURL(/\/dashboard\?tab=not-a-real-tab$/);
  await expectActiveTab(page, "Home");
  await expect(page.getByRole("heading", { name: "Breaking News" })).toBeVisible();
  await expect(page.locator(".site-preloader")).toHaveCount(0);

  await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
  for (const [width, height] of [[320, 800], [375, 900], [768, 900], [1024, 768], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    const mobile = width <= 767;
    const topTabs = page.getByRole("navigation", { name: "Member dashboard" });
    const bottomTabs = page.getByRole("navigation", { name: "Mobile primary navigation" });
    if (mobile) {
      await expect(topTabs).toBeHidden();
      await expect(bottomTabs).toBeVisible();
      for (const name of ["Home", "Discover", "Notifications", "Saved", "Profile"]) {
        await expect(bottomTabs.getByRole("link", { name, exact: true })).toHaveCount(1);
      }
    } else {
      await expect(topTabs).toBeVisible();
      await expect(bottomTabs).toBeHidden();
    }
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth, `dashboard should not overflow at ${width}px`).toBeLessThanOrEqual(width);
    await page.screenshot({ path: testInfo.outputPath(`dashboard-${width}.png`), fullPage: true });
  }

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "The Voice of Epe Division" })).toBeVisible();
  await expect(page.locator(".mobile-bottom-nav")).toHaveCount(0);
  await expectLocalSupabaseOnly(page);

  await page.goto("/dashboard?tab=home");
  await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});

test("signed-in Home and Discover render and filter only published story records", async ({ page, request }) => {
  test.setTimeout(60_000);
  const hydrationErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat/i.test(message.text())) hydrationErrors.push(message.text());
  });
  page.on("pageerror", (error) => {
    if (/hydrat/i.test(error.message)) hydrationErrors.push(error.message);
  });
  await setFixtureMode(request, "stories");
  await page.setViewportSize({ width: 1024, height: 900 });
  await limitToLocalOrigins(page);
  await signIn(page);
  await page.goto("/dashboard?tab=home");

  await expect(page.getByRole("link", { name: "Read breaking story: Smoke fixture: breaking headline" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Read: Smoke fixture: market story" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Read: Smoke fixture: sports story" })).toBeVisible();
  const missingMetadata = page.getByRole("link", { name: "Read: Smoke fixture: sports story" });
  await expect(missingMetadata.getByText("Byline unavailable")).toBeVisible();
  await expect(missingMetadata.getByText("Epe Division", { exact: true })).toBeVisible();
  // No photo: a text-first card, never a logo stand-in.
  await expect(missingMetadata.locator("img")).toHaveCount(0);
  await expect(page.locator('li[data-card="text"]').filter({ has: missingMetadata })).toHaveCount(1);
  await expect(page.locator("#recommendations-heading").locator("..")
    .getByText("Smoke fixture: breaking headline")).toHaveCount(0);

  await dashboardNavigation(page).getByRole("link", { name: "Discover", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Discover", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Read: Smoke fixture: market story" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Read: Smoke fixture: sports story" })).toBeVisible();

  await page.getByLabel("Search stories, topics and authors").fill("market");
  await page.getByRole("button", { name: "Search stories" }).click();
  await expect(page).toHaveURL(/\/dashboard\?tab=discover&q=market$/);
  await expect(page.getByRole("link", { name: "Read: Smoke fixture: market story" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Read: Smoke fixture: sports story" })).toHaveCount(0);
  await expect(page.getByText(/Showing 1 published story matching “market” on this page\./)).toBeVisible();
  await page.getByLabel("Search stories, topics and authors").fill("searchable");
  await page.getByRole("button", { name: "Search stories" }).click();
  await expect(page.getByRole("link", { name: "Read: Smoke fixture: market story" })).toBeVisible();
  await expectLocalSupabaseOnly(page);
  expect(hydrationErrors).toEqual([]);
});

test("signed-in mobile Discover keeps its final content link clear of the fixed tabs", async ({ page, request }) => {
  await setFixtureMode(request, "stories");
  await limitToLocalOrigins(page);
  await signIn(page);

  for (const width of [320, 375]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/dashboard?tab=discover");
    await expect(page.locator(".site-preloader")).toHaveCount(0);
    await page.addStyleTag({ content: "nextjs-portal { display: none !important; }" });
    const navigation = page.getByRole("navigation", { name: "Mobile primary navigation" });
    await expect(navigation).toBeVisible();
    await expect(navigation.getByRole("link", { name: "Discover", exact: true })).toHaveAttribute("aria-current", "page");

    const contentTarget = page.getByRole("main").getByRole("link").last();
    await contentTarget.scrollIntoViewIfNeeded();
    const navigationBox = await navigation.boundingBox();
    const contentBox = await contentTarget.boundingBox();
    expect(navigationBox).not.toBeNull();
    expect(contentBox).not.toBeNull();
    if (!navigationBox || !contentBox) throw new Error("Could not measure mobile navigation/content bounds");
    expect(contentBox.y + contentBox.height).toBeLessThanOrEqual(navigationBox.y);

    const contentIsHitTestable = await contentTarget.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const topmost = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
      return topmost === element || element.contains(topmost);
    });
    expect(contentIsHitTestable).toBe(true);
  }
  await expectLocalSupabaseOnly(page);
});

test("story query failures stay distinct from empty results on both dashboard feeds", async ({ page, request }) => {
  await setFixtureMode(request, "error");
  await page.setViewportSize({ width: 1024, height: 900 });
  await limitToLocalOrigins(page);
  await signIn(page);
  await page.goto("/dashboard?tab=home");
  await expect(page.getByRole("alert").filter({ hasText: "Breaking news is unavailable" })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: "Recommendations could not be loaded" })).toBeVisible();
  await expect(page.getByText("There are no active breaking stories right now.")).toHaveCount(0);

  await dashboardNavigation(page).getByRole("link", { name: "Discover", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Discover stories could not be loaded" })).toBeVisible();
  await expect(page.getByText("Published stories could not be loaded. No sample or unpublished stories are shown.")).toBeVisible();
  await expect(page.getByText("No stories published yet")).toHaveCount(0);
  await expectLocalSupabaseOnly(page);
});

test("member menu is compact, touch-friendly and navigates on tap", async ({ page, request }) => {
  await setFixtureMode(request, "empty");
  await page.setViewportSize({ width: 375, height: 812 });
  await signIn(page);
  await page.goto("/dashboard?tab=home");
  await page.getByRole("button", { name: "Open member menu" }).click();
  const menu = page.getByRole("dialog", { name: "Your EPE LAWA" });
  await expect(menu).toBeVisible();
  const discover = menu.getByRole("link", { name: /Discover/ });
  const dimensions = await discover.evaluate((element) => ({ height: element.getBoundingClientRect().height, font: Number.parseFloat(getComputedStyle(element.querySelector("span")!).fontSize) }));
  expect(dimensions.height).toBeGreaterThanOrEqual(44);
  expect(dimensions.height).toBeLessThan(60);
  expect(dimensions.font).toBeLessThanOrEqual(14);
  await discover.click();
  await expect(menu).not.toBeVisible();
  await expect(page).toHaveURL(/tab=discover/);
  await expect(page.getByRole("heading", { name: "Discover", level: 1 })).toBeVisible();
});

test("signed-in readers stay in member news when opening and leaving a story", async ({ page, request }) => {
  test.setTimeout(60_000);
  await setFixtureMode(request, "stories");
  await signIn(page);
  await page.setViewportSize({ width: 375, height: 850 });
  await page.goto("/news?q=market");
  await expect(page).toHaveURL(/\/dashboard\?tab=discover&q=market$/);
  await page.getByRole("link", { name: "Read: Smoke fixture: market story" }).click();
  await expect(page).toHaveURL(/\/news\/smoke-market-story/);
  await expect(page.getByRole("heading", { name: "Smoke fixture: market story" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Story controls" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to News" })).toHaveAttribute("href", "/news");
  await expect(page.getByRole("button", { name: "Save this story" })).toBeVisible();
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    const size = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, page: document.documentElement.scrollWidth }));
    expect(size.page, `member article at ${width}px`).toBeLessThanOrEqual(size.viewport + 1);
    await expect(page.getByRole("link", { name: "Back to News" })).toBeVisible();
  }
  await page.getByRole("link", { name: "Back to News" }).click();
  await expect(page).toHaveURL(/\/dashboard\?tab=discover/);
});

test("signed-out story retains public news navigation", async ({ page, request }) => {
  await setFixtureMode(request, "stories");
  await page.goto("/news/smoke-market-story");
  await expect(page.getByRole("heading", { name: "Smoke fixture: market story" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to News" })).toHaveAttribute("href", "/news");
  await expect(page.getByRole("navigation", { name: "Member reading navigation" })).toHaveCount(0);
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    const size = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, document: document.documentElement.scrollWidth }));
    expect(size.document, `public article at ${width}px`).toBeLessThanOrEqual(size.viewport + 1);
  }
});


test("recommendations stay newest first regardless of view totals", async ({ page, request }) => {
  await signIn(page);
  await setFixtureMode(request, "ranking");
  await page.goto("/dashboard?tab=home");
  const section = page.locator("section").filter({ has: page.locator("#recommendations-heading") });
  await expect(section.getByText("Latest stories, excluding breaking news")).toBeVisible();
  const stories = section.locator("li");
  await expect(stories).toHaveCount(2);
  await expect(stories.nth(0)).toContainText("Smoke fixture: market story");
  await expect(stories.nth(1)).toContainText("Smoke fixture: sports story");
  await expect(section.getByText("Recent published stories from the newsroom; not ranked by popularity.")).toHaveCount(0);
  await setFixtureMode(request, "stories");
  await page.reload();
  await expect(section.getByText("Latest stories, excluding breaking news")).toBeVisible();
  await expect(stories.nth(0)).toContainText("Smoke fixture: market story");
});
