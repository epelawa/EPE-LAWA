import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

/**
 * Shared EPE LAWA Supabase auth and data. No second database, no privileged
 * keys: only the public URL and anon key reach the app bundle (RLS protects
 * the data). Sessions rest in the device keystore via SecureStore.
 */
export class SupabaseConfigurationError extends Error {
  constructor() {
    super("Public Supabase configuration is missing. Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.");
    this.name = "SupabaseConfigurationError";
  }
}

function publicConfig(): { url: string; key: string } {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new SupabaseConfigurationError();
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" && !__DEV__) throw new SupabaseConfigurationError();
  if (parsed.username || parsed.password) throw new SupabaseConfigurationError();
  return { url, key };
}

const largePlatformStorage = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

// SecureStore on Android accepts keys of at most 31 characters.
const storageAdapter = Platform.OS === "android"
  ? {
      getItem: (key: string) => SecureStore.getItemAsync(key.slice(0, 31)),
      setItem: (key: string, value: string) => SecureStore.setItemAsync(key.slice(0, 31), value),
      removeItem: (key: string) => SecureStore.deleteItemAsync(key.slice(0, 31)),
    }
  : largePlatformStorage;

let client: SupabaseClient | null = null;

/** Lazily created singleton; throws a clear error when config is missing. */
export function supabase(): SupabaseClient {
  if (!client) {
    const { url, key } = publicConfig();
    client = createClient(url, key, {
      auth: { storage: storageAdapter, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false },
    });
  }
  return client;
}
