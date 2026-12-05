/**
 * "Continue with Google" — the same Google provider the website uses (Supabase Auth).
 *
 * 1. Native first (Android): the system Google account sheet
 *    (@react-native-google-signin/google-signin) returns a Google ID token for
 *    our web client, which Supabase verifies (signInWithIdToken). No browser,
 *    no password typed. Needs an Android OAuth client in Google Cloud with the
 *    app's SHA-1 fingerprints (upload key + Play App Signing key, production.md §2).
 * 2. Fallback on non-Android platforms: a secure system browser tab (Custom Tabs / ASWebAuthenticationSession)
 *    with PKCE, so the app never sees the Google password and a stolen redirect
 *    is useless without this phone's code verifier. Android stays in the app
 *    and reports configuration errors instead of silently switching to a website.
 *
 * After sign-in the database gives new members a profile with an automatic
 * username (ensure_my_profile, migration 20261214110000) which they can
 * change any time in Edit profile.
 */
import { Platform } from "react-native";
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
  return { code: read(query, "code"), error: read(query, "error_description") ?? read(hash, "error_description") ?? read(query, "error") ?? read(hash, "error") };
}

const usedCodes = new Set<string>();

/** Exchanges the one-time code for a session (once), then makes sure the member has a profile. */
export async function completeGoogleRedirect(url: string): Promise<boolean> {
  const { code, error } = parseAuthRedirect(url);
  if (error) throw new AppError("invalid", "google_sign_in", { serverMessage: "Google sign-in was not completed. Please try again." });
  if (!code) throw new AppError("invalid", "google_sign_in", { serverMessage: "Google sign-in did not return a verification code. Please try again." });
  if (usedCodes.has(code)) return true;
  const db = supabase();
  const { error: exchangeError } = await db.auth.exchangeCodeForSession(code);
  if (exchangeError) throw new AppError("auth", "google_sign_in", { serverMessage: "Google sign-in expired. Please try again." });
  // Record only a successful exchange. A transient failure must remain retryable.
  usedCodes.add(code);
  await db.rpc("ensure_my_profile").then(() => undefined, () => undefined);
  await useAuth.getState().refreshProfile();
  return true;
}

/** The website's Google OAuth web client (public). The ID token is issued for it, so Supabase accepts it. */
export const GOOGLE_WEB_CLIENT_ID =
  (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || "").trim() || "471449644624-e046658u384c0qjmo5qd1uc6rpibu60t.apps.googleusercontent.com";

type NativeGoogle = typeof import("@react-native-google-signin/google-signin");
let nativeModule: NativeGoogle | null | undefined;

function loadNativeGoogle(): NativeGoogle | null {
  if (nativeModule !== undefined) return nativeModule;
  try {
    // Missing in Expo Go and on web: then the browser flow is used.
    nativeModule = Platform.OS === "android" ? (require("@react-native-google-signin/google-signin") as NativeGoogle) : null;
  } catch {
    nativeModule = null;
  }
  return nativeModule;
}

type NativeSignInResult = "signed_in" | "cancelled" | "unavailable" | "configuration_error" | "auth_error";

/** "unavailable" means the native module is absent; browser fallback is for non-Android only. */
async function signInNatively(): Promise<NativeSignInResult> {
  const google = loadNativeGoogle();
  if (!google) return "unavailable";
  try {
    google.GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, offlineAccess: false, scopes: ["email", "profile"] });
    await google.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Always offer the account chooser (like prompt=select_account on the web).
    await google.GoogleSignin.signOut().catch(() => undefined);
    const response = await google.GoogleSignin.signIn();
    if (!google.isSuccessResponse(response)) return "cancelled";
    const idToken = response.data.idToken;
    if (!idToken) return "configuration_error";
    const db = supabase();
    const { error } = await db.auth.signInWithIdToken({ provider: "google", token: idToken });
    if (error) return "auth_error";
    await db.rpc("ensure_my_profile").then(() => undefined, () => undefined);
    await useAuth.getState().refreshProfile();
    return "signed_in";
  } catch (error) {
    if (google.isErrorWithCode(error) && error.code === google.statusCodes.SIGN_IN_CANCELLED) return "cancelled";
    if (google.isErrorWithCode(error) && error.code === google.statusCodes.IN_PROGRESS) return "cancelled";
    const code = google.isErrorWithCode(error) ? String(error.code).toUpperCase() : "";
    if (code === "10" || code === "DEVELOPER_ERROR") return "configuration_error";
    return "unavailable";
  }
}

export async function signInWithGoogle(): Promise<"signed_in" | "cancelled"> {
  const native = await signInNatively();
  if (native === "configuration_error") throw new AppError("server", "google_sign_in", { serverMessage: "Google sign-in setup is incomplete for this Android app. Please use email sign-in for now; the Android OAuth setup must be completed before Google sign-in can work." });
  if (native === "auth_error") throw new AppError("auth", "google_sign_in", { serverMessage: "Google could not verify your sign-in. Please try again or use email sign-in." });
  if (native === "signed_in" || native === "cancelled") return native;

  // Android must stay in the app; only platforms without this native module use
  // the secure browser flow. Never send Android users to a website login page.
  if (Platform.OS === "android") {
    throw new AppError("server", "google_sign_in", { serverMessage: "Google sign-in could not start on this app. Please update EPE LAWA and Google Play services, or use email sign-in." });
  }
  return signInWithGoogleInBrowser();
}

async function signInWithGoogleInBrowser(): Promise<"signed_in" | "cancelled"> {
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
