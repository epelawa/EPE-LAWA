/**
 * "Continue with Google" — the same Google provider the website uses (Supabase Auth).
 *
 * Android: ONLY the system Google account sheet
 * (@react-native-google-signin/google-signin). It returns a Google ID token
 * which Supabase verifies (signInWithIdToken). No browser ever opens (owner
 * brief, turn 115). If the sheet cannot finish, the person gets a plain
 * explanation and can use email instead.
 *
 * Which client the token is issued for matters: Google only completes the
 * sheet when the Android OAuth client (package + this build's SHA-1) is in the
 * SAME Google Cloud project as the web client passed here. The app's Android
 * client lives in the Firebase project (epelawa2026, 751874381073, where the
 * fingerprints are registered), so the token is requested for that project's
 * web client — the one in google-services.json — and Supabase lists it as an
 * accepted client ID next to the website's own client.
 *
 * iOS: the native sheet when an iOS client ID is configured
 * (EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID); until then Apple's in-app sign-in sheet
 * (ASWebAuthenticationSession, PKCE) — Android never uses it.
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

/** The website's Google OAuth web client (public): used by the browser flow (iOS without a native client). */
export const GOOGLE_WEB_CLIENT_ID =
  (process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || "").trim() || "471449644624-e046658u384c0qjmo5qd1uc6rpibu60t.apps.googleusercontent.com";

/**
 * The web client of the Firebase project that holds the app's Android OAuth
 * client (google-services.json, client_type 3). The native sheet issues the
 * ID token for this client; Supabase must list it under Google → Client IDs.
 */
export const GOOGLE_NATIVE_SERVER_CLIENT_ID =
  (process.env.EXPO_PUBLIC_GOOGLE_NATIVE_CLIENT_ID || "").trim() || "751874381073-pjh9847itoo5u8dsmkbmdf5aadms69c1.apps.googleusercontent.com";

/** Optional iOS OAuth client (phase F): turns on the native sheet on iPhone. */
export const GOOGLE_IOS_CLIENT_ID = (process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || "").trim();

type NativeGoogle = typeof import("@react-native-google-signin/google-signin");
let nativeModule: NativeGoogle | null | undefined;

function loadNativeGoogle(): NativeGoogle | null {
  if (nativeModule !== undefined) return nativeModule;
  try {
    // Missing in Expo Go and on web.
    const wanted = Platform.OS === "android" || (Platform.OS === "ios" && Boolean(GOOGLE_IOS_CLIENT_ID));
    nativeModule = wanted ? (require("@react-native-google-signin/google-signin") as NativeGoogle) : null;
  } catch {
    nativeModule = null;
  }
  return nativeModule;
}

export type NativeSignInResult = "signed_in" | "cancelled" | "unavailable" | "no_play_services" | "configuration_error" | "auth_error" | "network";

/** What the person is told when the Google sheet cannot finish (no technical words). */
export const GOOGLE_FAILURE_COPY: Record<Exclude<NativeSignInResult, "signed_in" | "cancelled">, string> = {
  configuration_error: "Google sign-in is not ready in this version of the app yet. Please sign in with your email for now.",
  auth_error: "Google confirmed your account but EPE LAWA could not finish signing you in. Please try again, or use your email.",
  no_play_services: "Google sign-in needs Google Play services on this phone. Please update Google Play services, or sign in with your email.",
  network: "You appear to be offline. Reconnect and try Google sign-in again.",
  unavailable: "Google sign-in is not available in this version of the app. Please sign in with your email.",
};

/** The last failure, for the owner's diagnostics (Account → About this app). Never shown as an error message. */
export let lastGoogleFailure: { result: NativeSignInResult; code: string; at: number } | null = null;

async function signInNatively(): Promise<NativeSignInResult> {
  const google = loadNativeGoogle();
  if (!google) return "unavailable";
  const fail = (result: NativeSignInResult, code = ""): NativeSignInResult => {
    lastGoogleFailure = { result, code, at: Date.now() };
    return result;
  };
  try {
    google.GoogleSignin.configure({
      webClientId: GOOGLE_NATIVE_SERVER_CLIENT_ID,
      ...(Platform.OS === "ios" && GOOGLE_IOS_CLIENT_ID ? { iosClientId: GOOGLE_IOS_CLIENT_ID } : {}),
      offlineAccess: false,
      scopes: ["email", "profile"],
    });
    if (Platform.OS === "android") await google.GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    // Always offer the account chooser (like prompt=select_account on the web).
    await google.GoogleSignin.signOut().catch(() => undefined);
    const response = await google.GoogleSignin.signIn();
    if (!google.isSuccessResponse(response)) return "cancelled";
    const idToken = response.data.idToken;
    if (!idToken) return fail("configuration_error", "no_id_token");
    const db = supabase();
    const { error } = await db.auth.signInWithIdToken({ provider: "google", token: idToken });
    if (error) return fail("auth_error", error.message.slice(0, 120));
    await db.rpc("ensure_my_profile").then(() => undefined, () => undefined);
    await useAuth.getState().refreshProfile();
    return "signed_in";
  } catch (error) {
    if (google.isErrorWithCode(error) && error.code === google.statusCodes.SIGN_IN_CANCELLED) return "cancelled";
    if (google.isErrorWithCode(error) && error.code === google.statusCodes.IN_PROGRESS) return "cancelled";
    if (google.isErrorWithCode(error) && error.code === google.statusCodes.PLAY_SERVICES_NOT_AVAILABLE) return fail("no_play_services", String(error.code));
    const code = google.isErrorWithCode(error) ? String(error.code).toUpperCase() : "";
    // 10 = DEVELOPER_ERROR: this build's fingerprint / client pair is not registered with Google.
    if (code === "10" || code === "DEVELOPER_ERROR") return fail("configuration_error", code);
    // 7 = NETWORK_ERROR.
    if (code === "7" || code === "NETWORK_ERROR") return fail("network", code);
    return fail("unavailable", code || (error instanceof Error ? error.message.slice(0, 80) : "unknown"));
  }
}

export async function signInWithGoogle(): Promise<"signed_in" | "cancelled"> {
  const native = await signInNatively();
  if (native === "signed_in" || native === "cancelled") return native;
  // Android never opens a browser for Google sign-in (owner brief, turn 115).
  if (Platform.OS === "android" || native !== "unavailable") {
    throw new AppError(native === "network" ? "offline" : "invalid", "google_sign_in", { serverMessage: GOOGLE_FAILURE_COPY[native] });
  }
  // iOS without a native client yet: Apple's in-app sign-in sheet.
  return signInWithGoogleInBrowser();
}

/** The callback screen may finish the sign-in a moment after the tab closes. */
async function waitForSession(ms: number): Promise<boolean> {
  const db = supabase();
  const until = Date.now() + ms;
  while (Date.now() < until) {
    const { data } = await db.auth.getSession();
    if (data.session) return true;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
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
    return (await waitForSession(result.type === "dismiss" ? 6000 : 1500)) ? "signed_in" : "cancelled";
  }
  await completeGoogleRedirect(result.url);
  return "signed_in";
}
