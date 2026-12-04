/**
 * "Continue with Google" — the same Google provider the website uses
 * (Supabase Auth), run in a secure system browser tab (Custom Tabs / ASWebAuthenticationSession)
 * with PKCE, so the app never sees the Google password and a stolen redirect
 * is useless without this phone's code verifier.
 *
 * After sign-in the database gives new members a profile with an automatic
 * username (ensure_my_profile, migration 20261214110000) which they can
 * change any time in Edit profile.
 */
import * as WebBrowser from "expo-web-browser";
import { AppError } from "../../lib/errors";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../stores/auth";

export const GOOGLE_REDIRECT = "epelawa://auth/callback";

WebBrowser.maybeCompleteAuthSession();

/** Reads ?code= / ?error_description= from the redirect (custom-scheme safe, no URL polyfill needed). */
export function parseAuthRedirect(url: string): { code: string | null; error: string | null } {
  const query = url.split("?")[1]?.split("#")[0] ?? "";
  const hash = url.split("#")[1] ?? "";
  const read = (source: string, key: string) => {
    const match = new RegExp(`(?:^|&)${key}=([^&]*)`).exec(source);
    return match ? decodeURIComponent(match[1]!.replace(/\+/g, " ")) : null;
  };
  return { code: read(query, "code"), error: read(query, "error_description") ?? read(hash, "error_description") ?? read(query, "error") };
}

const usedCodes = new Set<string>();

/** Exchanges the one-time code for a session (once), then makes sure the member has a profile. */
export async function completeGoogleRedirect(url: string): Promise<boolean> {
  const { code, error } = parseAuthRedirect(url);
  if (error) throw new AppError("invalid", "google_sign_in", { serverMessage: "Google sign-in was not completed. Please try again." });
  if (!code || usedCodes.has(code)) return Boolean(code);
  usedCodes.add(code);
  const db = supabase();
  const { error: exchangeError } = await db.auth.exchangeCodeForSession(code);
  if (exchangeError) throw new AppError("auth", "google_sign_in", { serverMessage: "Google sign-in expired. Please try again." });
  await db.rpc("ensure_my_profile").then(() => undefined, () => undefined);
  await useAuth.getState().refreshProfile();
  return true;
}

export async function signInWithGoogle(): Promise<"signed_in" | "cancelled"> {
  const db = supabase();
  const { data, error } = await db.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: GOOGLE_REDIRECT, skipBrowserRedirect: true, queryParams: { prompt: "select_account" } },
  });
  if (error || !data?.url) throw new AppError("server", "google_sign_in", { serverMessage: "Google sign-in is unavailable right now. Please use email instead." });
  const result = await WebBrowser.openAuthSessionAsync(data.url, GOOGLE_REDIRECT, { showInRecents: false, createTask: false });
  if (result.type !== "success") {
    // Android can hand the redirect to the app (auth/callback screen) instead of the tab.
    const { data: session } = await db.auth.getSession();
    return session.session ? "signed_in" : "cancelled";
  }
  await completeGoogleRedirect(result.url);
  return "signed_in";
}
