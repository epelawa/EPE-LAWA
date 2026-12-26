/**
 * Shared pieces for the read-only production audit. Nothing here writes to the
 * site: every spec only navigates, reads and observes.
 */
import type { Page } from "@playwright/test";
import { staticAssetPath, staticAssetProblem } from "./asset-diagnostics";

/** The five widths the layout must hold, same bar as the local smoke audit. */
export const VIEWPORTS = [
  { name: "360", width: 360, height: 740 },
  { name: "390", width: 390, height: 844 },
  { name: "768", width: 768, height: 1024 },
  { name: "1024", width: 1024, height: 768 },
  { name: "1440", width: 1440, height: 900 },
] as const;

/**
 * Public routes that exist as static pages in `frontend/apps/main/app`.
 * Dynamic pages (news articles, member profiles, tickets) are covered by the
 * dynamic-content checks, not this list. Admin pages get their own spec.
 */
export const PUBLIC_ROUTES = [
  "/",
  "/about",
  "/advertise",
  "/auth",
  "/auth/done",
  "/auth/link-expired",
  "/auth/link-problem",
  "/auth/verify",
  "/broadcasters",
  "/business-directory",
  "/business-directory/submit",
  "/careers",
  "/child-safety",
  "/contact",
  "/corrections",
  "/delete-account",
  "/editorial-policy",
  "/events",
  "/forgot-password",
  "/forum",
  "/gallery",
  "/get-the-app",
  "/guidelines",
  "/itan-ilu-mi",
  "/itan-ilu-mi/correction",
  "/live",
  "/login",
  "/map",
  "/map/contribute",
  "/news",
  "/newsletter",
  "/photo-credits",
  "/privacy",
  "/radio",
  "/radio/programmes",
  "/stores",
  "/support",
  "/terms",
  "/tourism",
  "/who-is-who",
  "/admin/login",
] as const;

/** Pages where content and images get a deeper look. */
export const DEEP_PAGES = ["/", "/news", "/map", "/tourism", "/stores", "/business-directory", "/live", "/radio"] as const;

/**
 * Known noise a real visitor's browser also sees. Supabase anon probes answer
 * 401/403 by design on public pages; Plerdy is a third-party widget outside the
 * site's control. Everything else is a finding.
 */
const IGNORED_CONSOLE = [
  /favicon/i,
  /plerdy/i,
  /resizeobserver/i,
  /err_blocked_by_client/i,
  /failed to load resource.*\b(401|403|429)\b/i,
];

export function watchPage(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(`uncaught exception: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    const url = message.location()?.url ?? "";
    if (IGNORED_CONSOLE.some((pattern) => pattern.test(text) || pattern.test(url))) return;
    problems.push(`console error: ${text}`);
  });
  page.on("response", (response) => {
    const headers = response.headers();
    const problem = staticAssetProblem(page.url(), response.url(), response.status(), headers["content-type"] ?? "", headers["x-vercel-cache"] ?? "");
    if (problem) problems.push(problem);
  });
  page.on("requestfailed", (request) => {
    const path = staticAssetPath(page.url(), request.url());
    if (path) problems.push(`build asset ${path} failed before a response`);
  });
  return problems;
}

/** Same overflow bar as the local smoke audit: nothing wider than the screen. */
export async function horizontalOverflow(page: Page): Promise<number> {
  const size = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  return Math.max(size.document, size.body) - size.viewport;
}
