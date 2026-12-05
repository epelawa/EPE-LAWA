/**
 * Remember me.
 *
 * After a successful email sign-in the app keeps the email and password on
 * this phone, inside the phone's secure key store (Android Keystore through
 * expo-secure-store), never in plain storage and never sent anywhere else.
 * Next time the sign-in screen opens, both are filled in and the app signs in
 * on its own, including after signing out. "Use another account" on that
 * screen, or "Forget saved sign-in" in Account, removes them.
 *
 * A wrong saved password (changed on the website) is removed straight away so
 * the app never keeps retrying it.
 */
import * as SecureStore from "expo-secure-store";

const KEY = "epelawa.auth.remembered.v1";
/** Kept from the older "remember my email" version, so the email still fills in. */
export const LAST_EMAIL_KEY = "epelawa.auth.last-email";

export type SavedLogin = { email: string; password: string };

const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export async function loadSavedLogin(): Promise<SavedLogin | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY, OPTIONS);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedLogin>;
    if (typeof parsed.email !== "string" || typeof parsed.password !== "string" || !parsed.email || !parsed.password) return null;
    return { email: parsed.email, password: parsed.password };
  } catch {
    return null;
  }
}

export async function saveLogin(email: string, password: string): Promise<void> {
  const clean = email.trim().toLowerCase();
  await SecureStore.setItemAsync(LAST_EMAIL_KEY, clean).catch(() => undefined);
  if (!password || password.length > 512) return;
  await SecureStore.setItemAsync(KEY, JSON.stringify({ email: clean, password } satisfies SavedLogin), OPTIONS).catch(() => undefined);
}

/** After a password change in the app, keep the saved copy in step. */
export async function updateSavedPassword(password: string): Promise<void> {
  const saved = await loadSavedLogin();
  if (saved) await saveLogin(saved.email, password);
}

export async function forgetSavedLogin(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY, OPTIONS).catch(() => undefined);
}

export async function lastEmail(): Promise<string | null> {
  return await SecureStore.getItemAsync(LAST_EMAIL_KEY).catch(() => null);
}
