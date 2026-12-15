/**
 * The Android app's admin-mode server actions (POST /api/mobile/admin). Only work
 * that needs a server secret is listed; everything else the app does with the
 * member's own Supabase session under RLS.
 */
export const MOBILE_ADMIN_ACTIONS = [
  "live.state",
  "live.create",
  "live.go",
  "live.pause",
  "live.end",
  "live.discard",
  "live.ingest-off",
  "live.whip",
  "live.ticker-add",
  "live.ticker-clear",
  "live.upload-start",
  "live.upload-finish",
  "live.upload-cancel",
  "live.recordings",
  "live.replay",
  "live.recording-delete",
  "alerts.send",
  "support.reply",
  "danger.files",
  "danger.backups",
  "danger.news",
  "danger.data",
  // News clean-up now: last month's news and its pictures (the database checks for a full admin).
  "news.cleanup",
  // Website admin actions run on the website's own code (lib/mobile-web-actions.ts).
  "web.run",
  // A signed address for one shrunk photo (WebP) sent straight to storage.
  "web.upload",
  // Fallback: the shrunk photo comes through the server when storage refuses the direct upload.
  "web.upload-relay",
  // Read-only views that need a server secret.
  "view.backups",
  "view.storage",
  "view.ai",
  "view.ai-desk",
  "view.ai-run",
  "view.settings",
  // One compressed image (data URL) stored for Itan Ilu Mi stories or payment proof.
  "media.store",
  // Kept only so builds made before the step-up was removed get an instant "ok" (no prompt).
  "admin.step-up",
  "admin.step-down",
] as const;

export type MobileAdminAction = (typeof MOBILE_ADMIN_ACTIONS)[number];

/** Optional tap target of an alert: a path on epelawa.com (or a full https://epelawa.com link). */
export function cleanAppLink(raw: string): string | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  if (value.startsWith("/") && !value.startsWith("//")) return value.slice(0, 300);
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && (url.hostname === "epelawa.com" || url.hostname === "www.epelawa.com")) return `${url.pathname}${url.search}`.slice(0, 300);
  } catch {
    // not a URL
  }
  return undefined;
}

/**
 * What each action needs, checked on the server before it runs (the database and
 * the website actions check again). Owner-only actions check staff_roles_authorized.
 */
export function capabilityFor(action: MobileAdminAction): "owner" | "admin.access" | "moderation.review" | "per-action" {
  // web.run checks the listed action's own capabilities; uploads and views check theirs in the route.
  if (action.startsWith("web.") || action.startsWith("view.") || action === "media.store") return "per-action";
  // The danger zone is the owner's; alerts to everyone match the website's Broadcast desk (owner and Super admins).
  if (action.startsWith("danger.")) return "owner";
  if (action === "support.reply") return "moderation.review";
  return "admin.access";
}
