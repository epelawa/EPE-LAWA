/**
 * Translation-ready text, dates and money.
 *
 * English is the only complete language today. Hausa, Yoruba, Igbo and Nigerian
 * Pidgin are registered so their translations can be dropped into
 * `TRANSLATIONS` later without touching screens: any key a language doesn't
 * have yet falls back to English, so a partial translation never shows a blank.
 *
 * Dates and times always use Nigerian formats in Lagos time (WAT), the same
 * clock as the server (lib/dates.ts); money is shown in naira (₦12,500).
 */
import { create } from "zustand";
import { formatDate, formatDateTime, relativeTime } from "./dates";
import { readJson, writeJson } from "./storage";

export type Locale = "en" | "ha" | "yo" | "ig" | "pcm";

/** Languages the app knows about; `ready` ones can be picked in Settings. */
export const LOCALES: { code: Locale; name: string; native: string; ready: boolean }[] = [
  { code: "en", name: "English", native: "English", ready: true },
  { code: "ha", name: "Hausa", native: "Hausa", ready: false },
  { code: "yo", name: "Yoruba", native: "Yorùbá", ready: false },
  { code: "ig", name: "Igbo", native: "Igbo", ready: false },
  { code: "pcm", name: "Nigerian Pidgin", native: "Naijá", ready: false },
];

const EN = {
  "settings.title": "Settings",
  "settings.account": "Account",
  "settings.account.note": "Profile, Village Square, your library and your data",
  "settings.privacy": "Privacy & Security",
  "settings.privacy.note": "Last seen, read receipts, password, devices, blocked members and app lock",
  "settings.notifications": "Notifications",
  "settings.notifications.note": "Chats, news, radio and app updates",
  "settings.appearance": "Appearance",
  "settings.appearance.note": "Dark mode, text size, bottom bar and gestures",
  "settings.storage": "Storage & Data",
  "settings.storage.note": "Cache, data saver, downloads and chat backup",
  "settings.about": "About",
  "settings.about.note": "Help, updates, share the app and legal",
  "common.tryAgain": "Try again",
  "common.offline": "You're offline",
  "common.cancel": "Cancel",
} as const;

export type TextKey = keyof typeof EN;

/** Translations by language. Empty ones fall back to English key by key. */
const TRANSLATIONS: Record<Locale, Partial<Record<TextKey, string>>> = { en: EN, ha: {}, yo: {}, ig: {}, pcm: {} };

const FILE = "app-locale.v1";

type LocaleStore = { locale: Locale; load: () => Promise<void>; setLocale: (locale: Locale) => void };

export const useLocale = create<LocaleStore>((set) => ({
  locale: "en",
  load: async () => {
    const saved = await readJson<{ locale?: Locale }>(FILE, {});
    const locale = LOCALES.find((l) => l.code === saved?.locale && l.ready)?.code ?? "en";
    set({ locale });
  },
  setLocale: (locale) => {
    if (!LOCALES.find((l) => l.code === locale)?.ready) return;
    set({ locale });
    void writeJson(FILE, { locale });
  },
}));

/** The text for `key` in the current language (English when not translated yet). `{name}` placeholders are filled from `vars`. */
export function t(key: TextKey, vars?: Record<string, string | number>): string {
  const locale = useLocale.getState().locale;
  const text = TRANSLATIONS[locale]?.[key] ?? EN[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`)) : text;
}

/** Same as `t`, re-rendering when the language changes. */
export function useT(): typeof t {
  useLocale((s) => s.locale);
  return t;
}

/** ₦12,500 from naira (whole naira without decimals). */
export function formatNaira(naira: number): string {
  if (!Number.isFinite(naira)) return "₦0";
  const whole = Math.trunc(Math.abs(naira));
  const kobo = Math.round((Math.abs(naira) - whole) * 100);
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${naira < 0 ? "-" : ""}₦${grouped}${kobo ? `.${String(kobo).padStart(2, "0")}` : ""}`;
}

export { formatDate, formatDateTime, relativeTime };
