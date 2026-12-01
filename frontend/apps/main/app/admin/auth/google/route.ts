import { cookies } from "next/headers";
import { after, NextResponse, type NextRequest } from "next/server";
import {
  ADMIN_OAUTH_COOKIE,
  adminGoogleReturnIssue,
  verifierForReturn,
  readAdminOAuthCookie,
  type AdminGoogleIssue,
} from "../../../../../admin/lib/google-oauth";
import { signInAdminWithGoogleCode } from "../../../../../admin/lib/supabase-access";
import { ACTIVITY_COOKIE, ACTIVITY_COOKIE_MAX_AGE_SECONDS } from "../../../../../admin/lib/session-policy";
import { requestMeta, writeAdminLog } from "../../../../lib/admin-activity";

export const dynamic = "force-dynamic";

function toLogin(request: NextRequest, issue: AdminGoogleIssue) {
  const response = NextResponse.redirect(new URL(`/admin/login?google=${issue}`, request.url));
  response.headers.set("Cache-Control", "no-store");
  return response;
}

async function log(request: NextRequest, event: "login" | "login_failed", email: string | null, actorId: string | null, reason: string | null) {
  try {
    await writeAdminLog({ event, actorId, actorEmail: email ?? "google", method: "GET", path: "/admin/auth/google", reason }, requestMeta(request.headers));
  } catch { /* best-effort */ }
}

/** Google → Supabase → here. State + PKCE verified, then the usual staff checks decide. */
export async function GET(request: NextRequest) {
  const cookieStore = await cookies();
  const pending = readAdminOAuthCookie(cookieStore.get(ADMIN_OAUTH_COOKIE)?.value);
  // Single use: the pending state is cleared whatever happens next.
  cookieStore.set(ADMIN_OAUTH_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", path: "/", maxAge: 0 });

  const params = request.nextUrl.searchParams;
  const returned = adminGoogleReturnIssue(params);
  if (returned) return toLogin(request, returned);
  const verifier = verifierForReturn(pending, params.get("state"));
  if (verifier === null || !pending) return toLogin(request, "expired");
  const code = params.get("code");
  if (!code) return toLogin(request, "error");

  const result = await signInAdminWithGoogleCode(code, verifier, {
    getAll: () => cookieStore.getAll().map(({ name, value }) => ({ name, value })),
    setAll: (entries) => {
      for (const entry of entries) {
        cookieStore.set(entry.name, entry.value, {
          ...(entry.options as Record<string, string | number | boolean | undefined>),
          httpOnly: true,
          secure: true,
          sameSite: "lax",
          path: "/",
          domain: undefined,
        });
      }
    },
  });
  if (!result.allowed) {
    // Logged after the response so the redirect is not held up by the audit write.
    after(() => log(request, "login_failed", result.email, null, result.userId ? "Google account is not active staff with admin access" : "Google sign-in could not be verified"));
    return toLogin(request, result.userId ? "denied" : "error");
  }
  after(() => log(request, "login", result.email, result.userId, "Google"));
  cookieStore.set(ACTIVITY_COOKIE.staff, String(Date.now()), {
    path: "/",
    maxAge: ACTIVITY_COOKIE_MAX_AGE_SECONDS,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    httpOnly: false,
  });
  const response = NextResponse.redirect(new URL(pending.next, request.url));
  response.headers.set("Cache-Control", "no-store");
  return response;
}
