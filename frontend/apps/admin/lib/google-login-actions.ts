"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { formRateAllowance } from "../../main/lib/form-server";
import { ADMIN_OAUTH_COOKIE, ADMIN_OAUTH_TTL_SECONDS, createAdminOAuthStart, trustedAdminOrigin } from "./google-oauth";

/** "Continue with Google" on the staff sign-in page. */
export async function startAdminGoogleSignIn(formData: FormData): Promise<void> {
  const supabaseUrl = process.env.SUPABASE_URL;
  if (!supabaseUrl || !(await formRateAllowance("auth_signin", 15))) redirect("/admin/login?google=error");
  const h = await headers();
  const origin = trustedAdminOrigin(h.get("x-forwarded-host") ?? h.get("host"), h.get("x-forwarded-proto"), process.env.NEXT_PUBLIC_SITE_URL ?? "https://epelawa.com");
  const start = await createAdminOAuthStart({ supabaseUrl, origin, next: formData.get("next") });
  (await cookies()).set(ADMIN_OAUTH_COOKIE, start.cookieValue, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: ADMIN_OAUTH_TTL_SECONDS,
  });
  redirect(start.authorizeUrl);
}
