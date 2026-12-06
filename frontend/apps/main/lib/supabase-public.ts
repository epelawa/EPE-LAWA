import { createClient } from "@supabase/supabase-js";
import { unstable_noStore as noStore } from "next/cache";
import { publicConfig, SupabaseConfigurationError } from "./supabase";
import { timedGlobal } from "./timed-fetch";

/**
 * Database client for public pages: the public key only, with no visitor
 * session and no cookies. Reading the session would make a page render for
 * each visitor; public pages instead render once, are served from the CDN, and
 * refresh when staff publish (lib/public-refresh.ts). Row level security still
 * limits every read to published, public rows.
 */
export function publicDb() {
  let config: { url: string; key: string };
  try {
    config = publicConfig();
  } catch (error) {
    // A build without database settings (CI) cannot prerender data pages: mark this
    // render as per-request instead of failing the build. Never happens when deployed.
    if (error instanceof SupabaseConfigurationError) noStore();
    throw error;
  }
  const { url, key } = config;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: timedGlobal(),
  });
}
