import { cookies, headers } from "next/headers";
import { adminRedirect as redirect } from "../lib/admin-redirect";
import { adminLoginHref } from "../lib/admin-path";
import { clearAdminSessionCookies, getAdminAccessForSession } from "../lib/supabase-access";
import { ACTIVITY_COOKIE, STAFF_INACTIVITY_MS, isInactiveSince } from "../lib/session-policy";
import { adminHref } from "../lib/admin-path";
import { routeAllowed } from "../lib/navigation";
import { createClient } from "../lib/supabase";

export async function AdminAccessGuard({
  children,
  loginPath,
}: Readonly<{ children: React.ReactNode; loginPath: string }>) {
  const cookieStore = await cookies();
  const requestHeaders = await headers();
  const access = await getAdminAccessForSession({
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

  if (!access.allowed || !access.userId) {
    if (access.staleSession) {
      clearAdminSessionCookies({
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
      const href = adminLoginHref(loginPath, requestHeaders.get("x-epe-lawa-admin-route"));
      return await redirect(`${href}${href.includes("?") ? "&" : "?"}reason=session_expired`);
    }
    return await redirect(adminLoginHref(loginPath, requestHeaders.get("x-epe-lawa-admin-route")));
  }
  // Staff sessions end after ten hours without recorded activity. The client
  // guard refreshes this first-party stamp; a stale value blocks the page even
  // when the tab was suspended before the guard could run.
  if (isInactiveSince(cookieStore.get(ACTIVITY_COOKIE.staff)?.value, STAFF_INACTIVITY_MS)) {
    return await redirect(`${loginPath}?reason=inactivity`);
  }
  // Role dashboards: an Editor, Support or Business admin only opens the pages
  // their role covers. Anything else sends them back to their dashboard.
  const route = requestHeaders.get("x-epe-lawa-admin-route");
  let capabilities: string[] = [];
  try {
    const { data } = await (await createClient()).rpc("staff_my_capabilities");
    capabilities = Array.isArray(data) ? data.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    capabilities = [];
  }
  // No route header (standalone dev server) or no answer: the access check above
  // already passed and the database still guards every read and change.
  if (route && capabilities.length > 0 && !routeAllowed(route, capabilities)) {
    return await redirect(adminHref("/?denied=role"));
  }
  return children;
}
