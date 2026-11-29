/**
 * The browser-local visitor key shared by the read counter and the visit
 * counter. A random key kept in the visitor's browser; it is not an account
 * id, an IP address or any other personal identifier.
 */
const VIEWER_KEY = "epe-lawa:viewer-key";

export function viewerKey(): string {
  try {
    const existing = window.localStorage.getItem(VIEWER_KEY);
    if (existing && /^[a-f0-9]{32}$/.test(existing)) return existing;
    const key = crypto.randomUUID().replaceAll("-", "");
    window.localStorage.setItem(VIEWER_KEY, key);
    return key;
  } catch {
    // Storage may be unavailable; fall back to a per-page random key so the
    // request still carries a well-formed value.
    return crypto.randomUUID().replaceAll("-", "");
  }
}
