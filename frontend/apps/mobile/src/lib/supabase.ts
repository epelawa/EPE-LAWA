import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { AppState, type AppStateStatus } from "react-native";
import { supabasePublicConfig } from "./config";
import { AppError, fromSupabase } from "./errors";
import { deadline } from "./http";

/**
 * Shared EPE LAWA Supabase auth and data. No second database, no privileged
 * keys: only the public project URL and publishable/anon key reach the app
 * bundle (`EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY`, or the
 * committed `expo.extra.publicConfig` fallback) and RLS protects the data.
 * Sessions rest in the device keystore via SecureStore.
 */
export class SupabaseConfigurationError extends Error {
  constructor() {
    super("Public Supabase configuration is missing. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.");
    this.name = "SupabaseConfigurationError";
  }
}

/* ---- SecureStore session storage --------------------------------------
 * SecureStore keys allow only [A-Za-z0-9._-] and values above ~2 KB are
 * unreliable on some Android devices, while a Supabase session is often
 * larger. Values are therefore written in small chunks under short keys.
 */
const CHUNK_SIZE = 1800;

function storeKey(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 24);
}

async function readChunked(key: string): Promise<string | null> {
  const base = storeKey(key);
  const count = Number(await SecureStore.getItemAsync(`${base}.n`));
  if (!Number.isInteger(count) || count <= 0) {
    // Sessions written by earlier builds used a single (truncated) key.
    return SecureStore.getItemAsync(key.slice(0, 31).replace(/[^A-Za-z0-9._-]/g, "_"));
  }
  let value = "";
  for (let index = 0; index < count; index += 1) {
    const part = await SecureStore.getItemAsync(`${base}.${index}`);
    if (part === null) return null;
    value += part;
  }
  return value;
}

async function removeChunked(key: string): Promise<void> {
  const base = storeKey(key);
  const count = Number(await SecureStore.getItemAsync(`${base}.n`));
  const total = Number.isInteger(count) && count > 0 ? count : 0;
  for (let index = 0; index < total; index += 1) await SecureStore.deleteItemAsync(`${base}.${index}`);
  await SecureStore.deleteItemAsync(`${base}.n`);
  await SecureStore.deleteItemAsync(key.slice(0, 31).replace(/[^A-Za-z0-9._-]/g, "_")).catch(() => undefined);
}

async function writeChunked(key: string, value: string): Promise<void> {
  await removeChunked(key);
  const base = storeKey(key);
  const parts = Math.max(1, Math.ceil(value.length / CHUNK_SIZE));
  for (let index = 0; index < parts; index += 1) {
    await SecureStore.setItemAsync(`${base}.${index}`, value.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE));
  }
  await SecureStore.setItemAsync(`${base}.n`, String(parts));
}

const secureStorage = {
  getItem: (key: string) => readChunked(key).catch(() => null),
  setItem: (key: string, value: string) => writeChunked(key, value).catch(() => undefined),
  removeItem: (key: string) => removeChunked(key).catch(() => undefined),
};

/** Every Supabase request gets a hard deadline so a dead network never spins forever. */
const SUPABASE_TIMEOUT_MS = 20_000;
const timedFetch: typeof fetch = (input, init) => {
  const timer = deadline(SUPABASE_TIMEOUT_MS, init?.signal ?? undefined);
  return fetch(input, { ...init, signal: timer.signal }).finally(timer.clear);
};

let client: SupabaseClient | null = null;

/** Lazily created singleton; throws a clear error when config is missing. */
export function supabase(): SupabaseClient {
  if (!client) {
    const config = supabasePublicConfig();
    if (!config) throw new SupabaseConfigurationError();
    client = createClient(config.url, config.key, {
      auth: {
        storage: secureStorage,
        storageKey: "epelawa-auth",
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
        // PKCE for "Continue with Google": the redirect's one-time code only works with this phone's verifier.
        flowType: "pkce",
      },
      global: { fetch: timedFetch, headers: { "x-client-info": "epelawa-mobile" } },
    });
    // Refresh tokens only while the app is in the foreground (Supabase's
    // React Native guidance) so background wake-ups never burn requests.
    const created = client;
    const onChange = (state: AppStateStatus) => {
      if (state === "active") created.auth.startAutoRefresh();
      else created.auth.stopAutoRefresh();
    };
    AppState.addEventListener("change", onChange);
    onChange((AppState.currentState ?? "active") as AppStateStatus);
  }
  return client;
}

type Result<T> = { data: T | null; error: { code?: string | null; message?: string | null; details?: string | null; hint?: string | null } | null; status?: number };

/**
 * Await a Supabase query and return its data, throwing a typed AppError on
 * failure. Every data function in the app goes through this, so a failure is
 * classified (offline / timeout / forbidden / …) instead of swallowed.
 */
export async function run<T>(source: string, query: PromiseLike<Result<T>>): Promise<T | null> {
  let result: Result<T>;
  try {
    result = await query;
  } catch (error) {
    if (error instanceof SupabaseConfigurationError) throw new AppError("config", source);
    throw fromSupabase({ message: error instanceof Error ? `${error.name} ${error.message}` : String(error) }, source);
  }
  if (result.error) throw fromSupabase(result.error, source, result.status);
  return result.data;
}

/** `run` for list queries: always an array. */
export async function rows<T>(source: string, query: PromiseLike<Result<T[]>>): Promise<T[]> {
  return (await run<T[]>(source, query)) ?? [];
}
