import { trafficLabels } from "./lib/traffic-attribution";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { isGateExempt, isAppRequest, maintenanceHtml, maintenanceState } from "./lib/maintenance";
import { contentSecurityPolicy, newCspNonce, publicContentSecurityPolicy, themeScriptHash, usesStrictScriptPolicy } from "./lib/csp";
import { adminRequestEvent, requestMeta, staffIdentity, writeAdminLog } from "./lib/admin-activity";
import { readAdminSessionFromCookies } from "../admin/lib/supabase-access";
import { crossSiteApiWrite } from "./lib/api-origin";
import { cdnListCacheHeader } from "./lib/cdn-cache";

const LOGGED_FIELD = /(^|_)(reason|note|notes|decision|status|action|comment|resolution)$/i;

/** Admin page opens and form submissions, logged after the response (admins only; never blocks the request). */
async function logAdminRequest(request: NextRequest, event: "page_view" | "action", body: Request | null) {
  const session = readAdminSessionFromCookies(request.cookies.getAll());
  if (!session?.access_token) return;
  const identity = await staffIdentity(session.access_token);
  if (!identity?.staff) return;
  const fields: Record<string, string> = {};
  let reason: string | null = null;
  if (body) {
    try {
      const form = await body.formData();
      for (const [name, value] of form.entries()) {
        if (typeof value !== "string" || !LOGGED_FIELD.test(name) || /password|token|secret/i.test(name)) continue;
        const key = name.replace(/^\d+_/, "");
        fields[key] = value.slice(0, 300);
        if (!reason && /reason|note|resolution|comment/i.test(key) && value.trim()) reason = value.trim().slice(0, 500);
      }
    } catch { /* unreadable body: log without fields */ }
  }
  await writeAdminLog({
    event,
    actorId: identity.id,
    actorEmail: identity.email,
    method: request.method,
    path: request.nextUrl.pathname,
    actionId: event === "action" ? request.headers.get("next-action") : null,
    reason,
    metadata: Object.keys(fields).length ? { fields } : {},
  }, requestMeta(request.headers));
}

export async function proxy(request: NextRequest, fetchEvent?: NextFetchEvent) {
  const pathname = request.nextUrl.pathname;
  if (process.env.TRAFFIC_ATTRIBUTION_ENABLED === "1") {
    // Temporary measured attribution; no raw URL/user-agent/header values.
    console.info(JSON.stringify({ traffic: 1, ...trafficLabels(pathname, request.headers) }));
  }
  const requestHeaders = new Headers(request.headers);
  // A visitor can never choose the nonce: drop any copy sent with the request.
  requestHeaders.delete("x-nonce");
  requestHeaders.delete("Content-Security-Policy");
  let policy: string;
  if (usesStrictScriptPolicy(pathname)) {
    // Private, per-visit pages: Next.js reads the nonce from this request header and stamps its scripts.
    const nonce = newCspNonce();
    policy = contentSecurityPolicy(nonce, [await themeScriptHash()]);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", policy);
  } else {
    policy = publicContentSecurityPolicy();
  }

  const cdnCache = cdnListCacheHeader(request.method, pathname, request.headers);
  const pass = () => {
    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set("Content-Security-Policy", policy);
    // Vercel's CDN reads this header; browsers keep Next's own Cache-Control.
    if (cdnCache) response.headers.set("Vercel-CDN-Cache-Control", cdnCache);
    return response;
  };

  if (crossSiteApiWrite(request.method, pathname, request.headers)) {
    return NextResponse.json({ error: "cross_site_request" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    requestHeaders.set("x-epe-lawa-admin-route", pathname);
    const logged = adminRequestEvent(request.method, pathname, request.headers);
    if (logged && fetchEvent) {
      // Small text forms only (cloned before the request is forwarded); uploads are never buffered for the log.
      const small = logged === "action" && (request.headers.get("content-type") ?? "").includes("multipart/form-data")
        && Number(request.headers.get("content-length") ?? "1000000") <= 64_000;
      const body = small ? request.clone() : null;
      fetchEvent.waitUntil(logAdminRequest(request, logged, body).catch(() => undefined));
    }
    return pass();
  }
  if (isGateExempt(pathname) || isAppRequest(pathname, request.headers) || await maintenanceState(process.env) === "off") return pass();
  const headers = {"Cache-Control":"no-store, private, max-age=0", "Retry-After":"300", "X-Robots-Tag":"noindex, nofollow", "Vary":"Accept", "Content-Security-Policy": contentSecurityPolicy(null)};
  if (pathname.startsWith("/api/") || !["GET", "HEAD"].includes(request.method)) {
    return NextResponse.json({error:"temporarily_unavailable"}, {status:503,headers});
  }
  const random = crypto.getRandomValues(new Uint8Array(1))[0] & 3;
  return new NextResponse(request.method === "HEAD" ? null : maintenanceHtml(random), {status:503,headers:{...headers,"Content-Type":"text/html; charset=utf-8"}});
}

export const config = {
  // Static files skip the proxy (each proxy run is a billed function call): build assets, Vercel's
  // own scripts, self-hosted fonts and every image, video or script file served from public/.
  // App routes that end in an extension (feed.xml, llms.txt, the .ics calendars, assetlinks.json)
  // still pass through, so the maintenance gate and security headers keep applying to them.
  //
  // On Vercel the proxy runs before the CDN cache, so a matched request costs a function call even
  // when the CDN already holds the answer. These public, CDN-cached GET endpoints return images or
  // JSON (no document, so no CSP to apply) and need no maintenance gate (gated pages never start
  // the polls; app traffic already bypasses it), so they skip it — docs/performance/PERFORMANCE_AUDIT.md:
  //   /api/media/thumb    every avatar, store logo and product tile in the Android app
  //   /news/<slug>/cover  story cover for the Share button
  //   /api/live/now       live bar poll (every open tab, every 3 min + on focus)
  //   /api/live/home      homepage "Just in" poll (every visible homepage tab, every minute)
  // Their route handlers export GET only, so no write can slip past the cross-site check.
  matcher: ["/((?!_next/static|_next/image|_vercel|fonts/|favicon.ico|api/media/thumb$|api/live/now$|api/live/home$|news/[^/]+/cover$|.*\\.(?:png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|mp4|webm|js|map)$).*)"],
};
