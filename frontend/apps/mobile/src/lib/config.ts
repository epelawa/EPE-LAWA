/**
 * Public runtime configuration — the single place the app learns where the
 * website and the shared Supabase project live.
 *
 * Resolution order for every value:
 *   1. `EXPO_PUBLIC_*` build-time environment (local `.env`, EAS env vars);
 *   2. `expo.extra.publicConfig` in app.json — committed, so every EAS build
 *      and every `expo start` works even when no environment is configured;
 *   3. a safe default (website origin only).
 *
 * Only public values belong here: the Supabase project URL and its
 * publishable/anon key are the same values the website ships to every
 * browser, and Row Level Security governs all access. NEVER add a
 * service-role key or any server secret.
 */
import Constants from "expo-constants";

type PublicConfig = {
  supabaseUrl?: string;
  supabaseKey?: string;
  siteUrl?: string;
  mediaBaseUrl?: string;
  radioLowDataBase?: string;
};

type Extra = { publicConfig?: PublicConfig; eas?: { projectId?: string } };

const extra: Extra = (Constants.expoConfig?.extra ?? {}) as Extra;
const fromApp: PublicConfig = extra.publicConfig ?? {};

/** The canonical website origin. `www` permanently redirects to the apex, and a
 * redirected POST loses its body, so API calls always target the apex host. */
export const DEFAULT_SITE_ORIGIN = "https://epelawa.com";

/** Normalise a configured site URL to a bare https origin, or null when unusable. */
export function normaliseOrigin(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  try {
    const url = new URL(value);
    const local = url.hostname === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local && __DEV__)) return null;
    if (url.username || url.password) return null;
    const host = url.host.replace(/^www\.epelawa\.com$/i, "epelawa.com");
    return `${url.protocol}//${host}`;
  } catch {
    return null;
  }
}

export const SITE_ORIGIN: string =
  normaliseOrigin(process.env.EXPO_PUBLIC_SITE_URL) ?? normaliseOrigin(fromApp.siteUrl) ?? DEFAULT_SITE_ORIGIN;

/** Kept for existing callers: the website origin every app API call is built from. */
export function siteUrl(): string {
  return SITE_ORIGIN;
}

/** Absolute website URL for a path such as `/news/my-story`. */
export function siteLink(path: string): string {
  return `${SITE_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
}

export type SupabasePublicConfig = { url: string; key: string };

/** Public Supabase settings, or null when neither env nor app.json provide them. */
export function supabasePublicConfig(): SupabasePublicConfig | null {
  const url = (process.env.EXPO_PUBLIC_SUPABASE_URL || fromApp.supabaseUrl || "").trim();
  const key = (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || fromApp.supabaseKey || "").trim();
  if (!url || !key) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && !__DEV__) return null;
    if (parsed.username || parsed.password) return null;
    return { url: parsed.origin, key };
  } catch {
    return null;
  }
}

/** Public R2 media base (optional). Missing means "no remote media key images". */
export const MEDIA_BASE_URL: string | null =
  (process.env.EXPO_PUBLIC_R2_PUBLIC_BASE_URL || fromApp.mediaBaseUrl || "").trim() || null;

export const EAS_PROJECT_ID: string | null =
  (process.env.EXPO_PUBLIC_EAS_PROJECT_ID || extra.eas?.projectId || "").trim() || null;

export const APP_VERSION: string = Constants.expoConfig?.version ?? "0.0.0";

/**
 * Base address of our own low-bitrate radio relay (32 kbit/s mono AAC per station,
 * see infra/radio-relay). Unset means "no low-data radio": Data Saver then plays
 * the stations' normal streams and says so.
 */
export const RADIO_LOW_DATA_BASE: string | null = httpsBase(process.env.EXPO_PUBLIC_RADIO_LOW_DATA_BASE || fromApp.radioLowDataBase);

function httpsBase(raw: string | null | undefined): string | null {
  try {
    const url = new URL((raw ?? "").trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    return url.toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** Version + native build number: changes with every store build (used to drop caches from older builds). */
export const APP_BUILD_ID: string = `${APP_VERSION}+${(Constants as { nativeBuildVersion?: string | null }).nativeBuildVersion ?? "dev"}`;
