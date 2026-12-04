/**
 * Username suggestion from a name — the same rules as the database's
 * member_handle_suggestion (accents and Yoruba tone marks removed,
 * a–z 0–9 and underscores, 3–24 characters, reserved words avoided).
 * The database adds a number if the handle is already taken.
 */
/** Same list as the website (app/dashboard/actions.ts). */
export const RESERVED_HANDLES = new Set([
  "admin", "administrator", "epelawa", "epe", "support", "moderator", "mod",
  "news", "radio", "api", "staff", "system", "help", "info", "contact",
  "official", "root", "security", "editor", "publisher", "deleted",
]);

export function suggestHandle(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 18)
    .replace(/_+$/g, "");
  // Too short, or looks official (admin, epelawa_…): no suggestion, the member chooses.
  if (base.length < 3 || RESERVED_HANDLES.has(base) || RESERVED_HANDLES.has(base.split("_")[0] ?? "")) return "";
  return base;
}
