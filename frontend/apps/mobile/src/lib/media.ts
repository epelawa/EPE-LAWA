/**
 * Public media resolution for R2-backed object keys (logos, portraits, body images).
 * Mirrors the website's lib/media rules: https-only base, path segments encoded,
 * and a missing/invalid base means "no image" — never a guessed URL.
 */
const MEDIA_BASE = process.env.EXPO_PUBLIC_R2_PUBLIC_BASE_URL;

export function publicMediaUrl(key: string | null | undefined): string | null {
  const trimmed = (key ?? "").trim();
  if (!trimmed) return null;
  if (!MEDIA_BASE || !/^https:\/\//i.test(MEDIA_BASE)) return null;
  return `${MEDIA_BASE.replace(/\/+$/, "")}/${trimmed.split("/").map(encodeURIComponent).join("/")}`;
}
