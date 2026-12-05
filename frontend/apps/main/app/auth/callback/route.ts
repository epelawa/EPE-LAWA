import { NextResponse, type NextRequest } from "next/server";
import { authLinkIssueFromParams, authLinkIssuePath, type AuthLinkIssue } from "../../../lib/auth-link-errors";
import { createClient } from "../../../lib/supabase";
import { safeAuthNext } from "../../../lib/safe-auth-next";
import { ACTIVITY_COOKIE, ACTIVITY_COOKIE_MAX_AGE_SECONDS } from "../../../lib/session-policy";
import { waitAtMost } from "../../../lib/bounded-wait";

function issueRedirect(request: NextRequest, issue: AuthLinkIssue) {
  return NextResponse.redirect(new URL(authLinkIssuePath(issue), request.url));
}

function issueFromExchangeError(error: { code?: string; message?: string }): AuthLinkIssue {
  const params = new URLSearchParams();
  if (error.code) params.set("error_code", error.code);
  if (error.message) params.set("error_description", error.message);
  return authLinkIssueFromParams(params) ?? "problem";
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const callbackIssue = authLinkIssueFromParams(params);
  if (callbackIssue) return issueRedirect(request, callbackIssue);

  const code = params.get("code");
  const destination = safeAuthNext(params.get("next"));
  if (!code) return issueRedirect(request, "problem");

  try {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) return issueRedirect(request, issueFromExchangeError(error));
    // Safety net, same as the app: make sure the member has a profile and a username,
    // even if the automatic one at sign-up did not get made. Never blocks sign-in.
    await waitAtMost(() => supabase.rpc("ensure_my_profile"));
    const response = NextResponse.redirect(new URL(destination, request.url));
    // A fresh sign-in (Google included) starts a fresh inactivity window. Without
    // this, an account linked to an older email login kept its stale stamp and
    // the dashboard's inactivity gate signed it straight back out.
    response.cookies.set(ACTIVITY_COOKIE.member, String(Date.now()), {
      path: "/",
      maxAge: ACTIVITY_COOKIE_MAX_AGE_SECONDS,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
    });
    return response;
  } catch {
    return issueRedirect(request, "problem");
  }
}
