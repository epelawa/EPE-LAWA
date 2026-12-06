/** Server-only, request-scoped Supabase client using only the publishable key
 * and the current user's access token. Authorization is revalidated on every
 * protected request before this client is constructed.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { adminRedirect as redirect } from "./admin-redirect";
import { getAdminAccessForSession, readAdminSessionFromCookies } from "./supabase-access";
import { timedGlobal } from "../../main/lib/timed-fetch";

function tokenClient(token: string) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key?.startsWith("sb_publishable_")) {
    throw new Error("Supabase is unavailable");
  }
  return createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: timedGlobal({ Authorization: `Bearer ${token}` }),
  });
}

/**
 * The Android app's admin mode signs requests with the member's bearer token instead
 * of the admin cookies. Its API route verifies that token (active staff profile plus
 * admin.access) and then runs the very same admin actions inside this scope, so the
 * app and the website share one implementation and RLS stays the authority.
 * Only server code can enter the scope; a browser can never set it.
 */
const bearerScope = new AsyncLocalStorage<ReturnType<typeof tokenClient>>();
const bearerUser = new AsyncLocalStorage<string>();

export async function runWithStaffToken<T>(token: string, task: () => Promise<T>, userId?: string | null): Promise<T> {
  const scoped = () => bearerScope.run(tokenClient(token), task);
  return userId ? await bearerUser.run(userId, scoped) : await scoped();
}

/**
 * The signed-in staff member's id when the request came from the Android app
 * (the token was verified by the route before entering the scope). Actions that
 * read the user id from the admin cookies use this first.
 */
export function scopedStaffUserId(): string | null {
  return bearerUser.getStore() ?? null;
}

export async function createClient() {
  const scoped = bearerScope.getStore();
  if (scoped) return scoped;
  const cookieStore = await cookies();
  const access = await getAdminAccessForSession({
    getAll: () => cookieStore.getAll().map(({ name, value }) => ({ name, value })),
    setAll: (entries) => {
      for (const entry of entries) {
        cookieStore.set(entry.name, entry.value, {
          ...(entry.options as Record<string, string | number | boolean | undefined>),
          httpOnly: true, secure: true, sameSite: "lax", path: "/", domain: undefined,
        });
      }
    },
  });
  if (!access.allowed || !access.userId) throw new Error("Unauthorized");
  const session = readAdminSessionFromCookies(
    cookieStore.getAll().map(({ name, value }) => ({ name, value })),
  );
  if (!session?.access_token) throw new Error("Unauthorized");
  return tokenClient(session.access_token);
}

/**
 * Workspace-stage client for pages and server actions. An unauthorised or dead
 * staff session never renders an "access denied" or "could not load" panel —
 * it bounces through the login screen to mint a fresh token pair. Callers that
 * must tolerate a missing session (the root shell) keep using createClient.
 */
export type StaffClient = Awaited<ReturnType<typeof createClient>>;

export async function createStaffClient() {
  try {
    return await createClient();
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "Unauthorized") throw error;
    return await redirect("/login?reason=session_expired");
  }
}
