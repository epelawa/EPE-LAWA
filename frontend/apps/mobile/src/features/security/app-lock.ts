/**
 * Optional app lock (Settings → Privacy & Security → App lock).
 *
 * Off by default. When on, the app asks for a 4–6 digit PIN — or the phone's
 * fingerprint / face unlock when the member allows it — at launch and when it
 * comes back after more than 30 seconds in the background. The PIN is never
 * stored: only a salted SHA-256 hash, in the Keychain / Keystore. Five wrong
 * PINs in a row wait 30 seconds. Signing out turns the lock off.
 */
import * as SecureStore from "expo-secure-store";
import * as LocalAuthentication from "expo-local-authentication";
import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytes } from "expo-crypto";
import { create } from "zustand";

const KEY = "epelawa.app-lock.v1";
export const LOCK_AFTER_MS = 30_000;
export const PIN_MIN = 4;
export const PIN_MAX = 6;
const MAX_TRIES = 5;
const WAIT_MS = 30_000;

/** `len` = the PIN length, so the PIN is only checked (and a wrong try only counted) once it is complete. */
type Saved = { hash: string; salt: string; biometric: boolean; len?: number };

type LockStore = {
  loaded: boolean;
  enabled: boolean;
  biometric: boolean;
  /** Length of the PIN when known (null for a lock set before lengths were saved). */
  pinLength: number | null;
  locked: boolean;
  failures: number;
  waitUntil: number;
  load: () => Promise<void>;
  lock: () => void;
  unlock: () => void;
};

export const useAppLock = create<LockStore>((set, get) => ({
  loaded: false,
  enabled: false,
  biometric: false,
  pinLength: null,
  locked: false,
  failures: 0,
  waitUntil: 0,
  load: async () => {
    if (get().loaded) return;
    const saved = await readSaved();
    // Locked from the start when on: nothing personal shows before the PIN.
    set({ loaded: true, enabled: Boolean(saved), biometric: Boolean(saved?.biometric), pinLength: saved?.len ?? null, locked: Boolean(saved) });
  },
  lock: () => { if (get().enabled) set({ locked: true }); },
  unlock: () => set({ locked: false, failures: 0, waitUntil: 0 }),
}));

async function readSaved(): Promise<Saved | null> {
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Saved;
    return parsed?.hash && parsed?.salt ? parsed : null;
  } catch {
    return null;
  }
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashPin(pin: string, salt: string): Promise<string> {
  return digestStringAsync(CryptoDigestAlgorithm.SHA256, `epelawa-app-lock:${salt}:${pin}`);
}

export function validPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_MIN},${PIN_MAX}}$`).test(pin);
}

/** The phone can unlock with a fingerprint or face (hardware present and set up). */
export async function biometricAvailable(): Promise<boolean> {
  const has = await LocalAuthentication.hasHardwareAsync().catch(() => false);
  return has && (await LocalAuthentication.isEnrolledAsync().catch(() => false));
}

export async function enableAppLock(pin: string, biometric: boolean): Promise<void> {
  if (!validPin(pin)) throw new Error("pin");
  const salt = hex(getRandomBytes(16));
  const saved: Saved = { hash: await hashPin(pin, salt), salt, biometric, len: pin.length };
  await SecureStore.setItemAsync(KEY, JSON.stringify(saved), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  useAppLock.setState({ loaded: true, enabled: true, biometric, pinLength: pin.length, locked: false, failures: 0 });
}

export async function setLockBiometric(on: boolean): Promise<void> {
  const saved = await readSaved();
  if (!saved) return;
  await SecureStore.setItemAsync(KEY, JSON.stringify({ ...saved, biometric: on }), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
  useAppLock.setState({ biometric: on });
}

export async function disableAppLock(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY).catch(() => undefined);
  useAppLock.setState({ enabled: false, biometric: false, pinLength: null, locked: false, failures: 0, waitUntil: 0 });
}

/**
 * Checks a PIN; counts failures and makes the member wait after five wrong ones.
 * `count: false` checks without counting a failure (used only for an older lock
 * whose PIN length isn't known, while fewer than six digits are typed).
 */
export async function checkPin(pin: string, count = true): Promise<"ok" | "wrong" | "wait"> {
  const state = useAppLock.getState();
  if (Date.now() < state.waitUntil) return "wait";
  const saved = await readSaved();
  if (!saved) {
    useAppLock.getState().unlock();
    return "ok";
  }
  if ((await hashPin(pin, saved.salt)) === saved.hash) {
    useAppLock.getState().unlock();
    return "ok";
  }
  if (!count) return "wrong";
  const failures = state.failures + 1;
  if (failures >= MAX_TRIES) {
    useAppLock.setState({ failures: 0, waitUntil: Date.now() + WAIT_MS });
    return "wait";
  }
  useAppLock.setState({ failures });
  return "wrong";
}

export async function unlockWithBiometric(): Promise<boolean> {
  if (!useAppLock.getState().biometric || !(await biometricAvailable())) return false;
  const result = await LocalAuthentication.authenticateAsync({ promptMessage: "Unlock Epe Lawa", cancelLabel: "Use PIN", disableDeviceFallback: true }).catch(() => null);
  if (result?.success) {
    useAppLock.getState().unlock();
    return true;
  }
  return false;
}
