import { NextResponse, type NextRequest } from "next/server";
import { formRateAllowance } from "../../../../../lib/form-server";
import { ADMIN_OAUTH_COOKIE, ADMIN_OAUTH_TTL_SECONDS, createAdminOAuthStart, trustedAdminOrigin } from "../../../../../../admin/lib/google-oauth";

export const dynamic = "force-dynamic";

/**
 * "Continue with Google" on the staff sign-in pages is a plain link to this route.
 *
 * It used to be a server action, which needed the page's JavaScript to load and then an extra
 * round trip before the browser could leave for Google, with no visible feedback in between
 * (owner: "admin Google doesn't respond fast"). A link starts the redirect at once, even before
 * the page has hydrated. The checks are unchanged: shared sign-in rate limit, trusted origin,
 * single-use state and PKCE verifier in an httpOnly cookie, and a safe return path.
 */
export async function GET(request: NextRequest) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const fail = () => {
    const response = NextResponse.redirect(new URL("/admin/login?google=error", request.url), 303);
    response.headers.set("Cache-Control", "no-store");
    return response;
  };
  if (!supabaseUrl || !(await formRateAllowance("auth_signin", 15))) return fail();
  const origin = trustedAdminOrigin(
    request.headers.get("x-forwarded-host") ?? request.headers.get("host"),
    request.headers.get("x-forwarded-proto"),
    process.env.NEXT_PUBLIC_SITE_URL ?? "https://epelawa.com",
  );
  const start = await createAdminOAuthStart({ supabaseUrl, origin, next: request.nextUrl.searchParams.get("next") });
  const response = NextResponse.redirect(start.authorizeUrl, 303);
  response.cookies.set(ADMIN_OAUTH_COOKIE, start.cookieValue, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: ADMIN_OAUTH_TTL_SECONDS,
  });
  response.headers.set("Cache-Control", "no-store");
  // Never let a crawler or link preview start a flow.
  response.headers.set("X-Robots-Tag", "noindex");
  return response;
}
