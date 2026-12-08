/**
 * Sign in with Apple (iPhone, phase F). App Store guideline 4.8: an app that
 * offers Google sign-in must also offer Sign in with Apple.
 *
 * Native only: Apple's own sheet → identity token → Supabase signInWithIdToken
 * (provider "apple"). A random nonce is created on the phone; Apple receives
 * its SHA-256 and Supabase checks the original, so a token cannot be replayed.
 * Apple shares the person's name only the very first time, so it is saved to
 * the account then (the automatic username comes from it). "Hide my email"
 * addresses work like any other email.
 *
 * Owner setup (production.md §16): Supabase → Authentication → Providers →
 * Apple → enable, Client IDs: com.epelawa.mobile (no secret is needed for the
 * native flow); the App ID needs the "Sign in with Apple" capability, which
 * EAS adds from app.json (ios.usesAppleSignIn).
 */
import { Platform } from "react-native";
import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytes } from "expo-crypto";
import { AppError } from "../../lib/errors";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../stores/auth";

type AppleModule = typeof import("expo-apple-authentication");

function appleModule(): AppleModule | null {
  if (Platform.OS !== "ios") return null;
  try {
    return require("expo-apple-authentication") as AppleModule;
  } catch {
    return null;
  }
}

/** True on iPhones that can show Apple's sheet (iOS 13+, module present). */
export async function appleSignInAvailable(): Promise<boolean> {
  const apple = appleModule();
  if (!apple) return false;
  return apple.isAvailableAsync().catch(() => false);
}

function randomNonce(): string {
  return Array.from(getRandomBytes(32), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const APPLE_FAILURE_COPY = {
  unavailable: "Sign in with Apple isn't available on this phone. Use email instead.",
  refused: "Apple confirmed your account but EPE LAWA could not finish signing you in. Please try again in a moment or use email.",
  failed: "Sign in with Apple didn't finish. Please try again.",
} as const;

export async function signInWithApple(): Promise<"signed_in" | "cancelled"> {
  const apple = appleModule();
  if (!apple || !(await apple.isAvailableAsync().catch(() => false))) {
    throw new AppError("config", "apple_sign_in", { serverMessage: APPLE_FAILURE_COPY.unavailable });
  }
  const nonce = randomNonce();
  const hashed = await digestStringAsync(CryptoDigestAlgorithm.SHA256, nonce);
  let credential: Awaited<ReturnType<AppleModule["signInAsync"]>>;
  try {
    credential = await apple.signInAsync({
      requestedScopes: [apple.AppleAuthenticationScope.FULL_NAME, apple.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
  } catch (cause) {
    if ((cause as { code?: string } | null)?.code === "ERR_REQUEST_CANCELED") return "cancelled";
    throw new AppError("auth", "apple_sign_in", { serverMessage: APPLE_FAILURE_COPY.failed });
  }
  if (!credential.identityToken) throw new AppError("auth", "apple_sign_in", { serverMessage: APPLE_FAILURE_COPY.failed });

  const db = supabase();
  const { error } = await db.auth.signInWithIdToken({ provider: "apple", token: credential.identityToken, nonce });
  if (error) throw new AppError("auth", "apple_sign_in", { serverMessage: APPLE_FAILURE_COPY.refused });

  // Apple sends the name only on the first sign-in: keep it for the profile.
  const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(" ").trim();
  if (name) await db.auth.updateUser({ data: { full_name: name, display_name: name } }).then(() => undefined, () => undefined);
  await db.rpc("ensure_my_profile").then(() => undefined, () => undefined);
  await useAuth.getState().refreshProfile();
  return "signed_in";
}
