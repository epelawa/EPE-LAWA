/**
 * Public media resolution for R2-backed object keys (logos, portraits, body images).
 * Mirrors the website's lib/media rules: https-only base, path segments encoded,
 * and a missing/invalid base means "no image" — never a guessed URL.
 */
import { MEDIA_BASE_URL } from "./config";

export function publicMediaUrl(key: string | null | undefined, base: string | null = MEDIA_BASE_URL): string | null {
  const trimmed = (key ?? "").trim();
  if (!trimmed || trimmed.startsWith("/") || trimmed.includes("\\")) return null;
  // Already an absolute https URL (some rows store full URLs).
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  const segments = trimmed.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) return null;
  if (!base || !/^https:\/\//i.test(base)) return null;
  return `${base.replace(/\/+$/, "")}/${segments.map(encodeURIComponent).join("/")}`;
}
