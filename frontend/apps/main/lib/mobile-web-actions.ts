/**
 * Website admin actions the Android app may run (POST /api/mobile/admin,
 * action "web.run"). The app sends the action name and the same form fields the
 * website form sends; the server runs the website's own action with the member's
 * token (runWithStaffToken), so validation, photo storage, publish alerts and
 * public page refreshes are the website's — the app can never do more, or
 * something different, than the website admin.
 *
 * `caps`: the server checks that the person holds at least one of these before
 * running; every action then checks its own access again (and the database
 * checks once more). "full" means the owner or a Super admin (staff_full_admin).
 */

type Loaded = (...args: never[]) => Promise<unknown>;
export type WebActionSpec = {
  /** Loads the website action (kept lazy so the route only loads what it runs). */
  load: () => Promise<Loaded>;
  caps: readonly string[] | "full";
  /** How the website calls it: with the form, with (previousState, form), or with nothing. */
  call: "form" | "state" | "none";
};

const news = () => import("../../admin/lib/actions");
const people = () => import("../../admin/app/(protected)/people/actions");
const radio = () => import("../../admin/app/(protected)/radio/actions");
const media = () => import("../../admin/app/(protected)/media/actions");
const careers = () => import("../../admin/app/(protected)/careers/actions");
const ads = () => import("../../admin/app/(protected)/ads/actions");
const roles = () => import("../../admin/app/(protected)/roles/actions");
const business = () => import("../../admin/app/(protected)/business-review/actions");
const mapPlaces = () => import("../../admin/app/(protected)/map-places/actions");
const aiDesk = () => import("../../admin/lib/ai-actions");

const NEWS_EDIT = ["article.create", "article.review", "article.publish"] as const;

export const WEB_ACTIONS = {
  // Newsroom
  "news.create": { load: async () => (await news()).createArticleWithFeedback, caps: ["article.create"], call: "form" },
  "news.save-draft": { load: async () => (await news()).saveDraftWithFeedback, caps: NEWS_EDIT, call: "form" },
  "news.revise": { load: async () => (await news()).reviseArticleWithFeedback, caps: NEWS_EDIT, call: "form" },
  "news.publish": { load: async () => (await news()).publishArticle, caps: ["article.publish"], call: "form" },
  "news.unpublish": { load: async () => (await news()).unpublishArticle, caps: ["article.unpublish"], call: "form" },
  "news.delete": { load: async () => (await news()).deleteArticle, caps: ["article.unpublish", "article.publish"], call: "form" },
  "news.breaking": { load: async () => (await news()).setArticleBreaking, caps: ["article.publish"], call: "form" },
  "news.tags": { load: async () => (await news()).saveArticleTags, caps: ["article.review", "article.create"], call: "form" },
  // Reader reports
  "corrections.resolve": { load: async () => (await import("../../admin/app/(protected)/corrections/actions")).resolveCorrection, caps: ["article.review"], call: "form" },
  "map.decide": { load: async () => (await import("../../admin/app/(protected)/map-corrections/actions")).decideMapCorrection, caps: ["map.review"], call: "form" },
  // Map places (gazetteer, T145): the same review, edit, lookup and GIS import as the website
  "map-places.save": { load: async () => (await mapPlaces()).savePlace, caps: ["map.places.manage"], call: "form" },
  "map-places.review": { load: async () => (await mapPlaces()).reviewPlace, caps: ["map.places.manage"], call: "form" },
  "map-places.locate": { load: async () => (await mapPlaces()).locateMissingPlaces, caps: ["map.places.manage"], call: "none" },
  "map-places.arcgis": { load: async () => (await mapPlaces()).importArcgisLayer, caps: ["map.places.import"], call: "form" },
  // Businesses (editor)
  "business.update": { load: async () => (await business()).staffUpdateBusiness, caps: ["business.review"], call: "state" },
  "business.create": { load: async () => (await business()).staffCreateBusiness, caps: ["business.review"], call: "state" },
  "business.delete": { load: async () => (await business()).deleteBusiness, caps: ["business.review"], call: "form" },
  "business.feature": { load: async () => (await business()).featureBusiness, caps: ["business.review"], call: "form" },
  "business.verify": { load: async () => (await business()).setBusinessVerified, caps: ["business.review"], call: "form" },
  // Events
  "events.decide": { load: async () => (await import("../../admin/lib/event-actions")).decideEvent, caps: ["events.review", "article.publish"], call: "form" },
  // Who is Who
  "people.save": { load: async () => (await people()).savePerson, caps: ["people.manage"], call: "form" },
  // Broadcasters: the public on-air roster (the website's /broadcasters page).
  "broadcasters.save": { load: async () => (await import("../../admin/app/(protected)/broadcasters/actions")).saveBroadcaster, caps: ["radio.manage"], call: "form" },
  "broadcasters.status": { load: async () => (await import("../../admin/app/(protected)/broadcasters/actions")).setBroadcasterStatus, caps: ["radio.manage"], call: "form" },
  "people.source": { load: async () => (await people()).addSource, caps: ["people.manage"], call: "form" },
  "people.source-visibility": { load: async () => (await people()).sourceVisibility, caps: ["people.manage"], call: "form" },
  "people.office": { load: async () => (await people()).addOffice, caps: ["people.manage"], call: "form" },
  "people.status": { load: async () => (await people()).changeStatus, caps: ["people.manage"], call: "form" },
  "people.verify": { load: async () => (await people()).verifyPerson, caps: ["people.manage"], call: "form" },
  "people.unverify": { load: async () => (await people()).unverifyPerson, caps: ["people.manage"], call: "form" },
  "people.correction": { load: async () => (await people()).resolveCorrection, caps: ["people.manage"], call: "form" },
  // Ìtàn Ìlú Mi
  "history.decide": { load: async () => (await import("../../admin/lib/history-actions")).decideHistoryContribution, caps: ["history.review"], call: "form" },
  "history.correction": { load: async () => (await import("../../admin/lib/history-actions")).resolveHistoryCorrection, caps: ["history.review"], call: "form" },
  // Tourism
  "tourism.decide": { load: async () => (await import("../../admin/lib/tourism-actions")).decideTourismSubmission, caps: ["tourism.review"], call: "form" },
  // Radio
  "radio.programme-save": { load: async () => (await radio()).saveProgramme, caps: ["radio.manage"], call: "form" },
  "radio.schedule-save": { load: async () => (await radio()).saveSchedule, caps: ["radio.manage"], call: "form" },
  "radio.programme-delete": { load: async () => (await radio()).deleteProgramme, caps: ["radio.manage"], call: "form" },
  "radio.schedule-delete": { load: async () => (await radio()).deleteSchedule, caps: ["radio.manage"], call: "form" },
  // Media library
  "media.add": { load: async () => (await media()).addGalleryPhoto, caps: ["site.content"], call: "form" },
  "media.remove": { load: async () => (await media()).removeGalleryPhoto, caps: ["site.content"], call: "form" },
  // Careers
  "careers.save": { load: async () => (await careers()).saveJob, caps: ["careers.manage"], call: "form" },
  "careers.status": { load: async () => (await careers()).setJobStatus, caps: ["careers.manage"], call: "form" },
  "careers.application": { load: async () => (await careers()).decideApplication, caps: ["careers.manage"], call: "form" },
  // Ads
  "ads.assign": { load: async () => (await ads()).assignAds, caps: ["advertising.manage"], call: "form" },
  "ads.update": { load: async () => (await ads()).updateAdSlot, caps: ["advertising.manage"], call: "form" },
  "ads.remove": { load: async () => (await ads()).removeAd, caps: ["advertising.manage"], call: "form" },
  // Roles
  "roles.save": { load: async () => (await roles()).saveRole, caps: ["staff.roles.manage"], call: "form" },
  "roles.delete": { load: async () => (await roles()).deleteRole, caps: ["staff.roles.manage"], call: "form" },
  "roles.assign": { load: async () => (await roles()).assignRole, caps: ["staff.roles.manage"], call: "form" },
  "roles.demote": { load: async () => (await roles()).demoteStaff, caps: ["staff.roles.manage"], call: "form" },
  // Site and legal pages
  "pages.site-save": { load: async () => (await import("../../admin/app/(protected)/site-pages/actions")).saveSitePage, caps: ["site.content"], call: "form" },
  "pages.legal-save": { load: async () => (await import("../../admin/app/(protected)/legal-pages/actions")).saveLegalPage, caps: ["site.content"], call: "form" },
  // Backups
  "backups.request": { load: async () => (await import("../../admin/app/(protected)/backups/actions")).requestBackup, caps: ["backup.create"], call: "state" },
  "backups.restore": { load: async () => (await import("../../admin/app/(protected)/backups/actions")).restoreBackup, caps: ["backup.restore"], call: "state" },
  "backups.restore_test": { load: async () => (await import("../../admin/app/(protected)/backups/actions")).requestRestoreTest, caps: ["backup.create"], call: "state" },
  // Emails (the database lets only the owner claim the queue)
  "emails.send": { load: async () => (await import("../../admin/app/(protected)/emails/actions")).sendQueuedEmails, caps: ["audit.read"], call: "none" },
  "emails.retry": { load: async () => (await import("../../admin/app/(protected)/emails/actions")).retryFailedEmails, caps: ["audit.read"], call: "none" },
  // App problems
  "problems.clear": { load: async () => (await import("../../admin/app/(protected)/app-problems/actions")).clearProblems, caps: ["audit.read"], call: "form" },
  // Storage (deletes files: owner and Super admins)
  "storage.check": { load: async () => (await import("../../admin/lib/storage-actions")).checkUnusedFiles, caps: "full", call: "form" },
  "storage.remove": { load: async () => (await import("../../admin/lib/storage-actions")).removeUnusedFiles, caps: "full", call: "form" },
  "storage.compress": { load: async () => (await import("../../admin/lib/storage-actions")).compressAllImages, caps: "full", call: "form" },
  // AI assistant (the actions themselves allow only the owner)
  "ai.send": { load: async () => (await import("../../admin/lib/ai-chat-actions")).sendAdminChat, caps: "full", call: "form" },
  "ai.confirm": { load: async () => (await import("../../admin/lib/ai-chat-actions")).confirmAdminChatAction, caps: "full", call: "form" },
  "ai.cancel": { load: async () => (await import("../../admin/lib/ai-chat-actions")).cancelAdminChatAction, caps: "full", call: "form" },
  "ai.clear": { load: async () => (await import("../../admin/lib/ai-chat-actions")).clearAdminChat, caps: "full", call: "none" },
  "ai.auto-confirm": { load: async () => (await import("../../admin/lib/ai-chat-actions")).toggleAdminChatAutoConfirm, caps: "full", call: "none" },
  // AI Scheduler and AI processes (the actions themselves allow only the owner and Super admins)
  "ai.run-now": { load: async () => (await aiDesk()).runAiJobNow, caps: "full", call: "form" },
  "ai.settings-save": { load: async () => (await aiDesk()).saveAiSettings, caps: "full", call: "form" },
  "ai.schedules-save": { load: async () => (await aiDesk()).saveAiJobSchedules, caps: "full", call: "form" },
  "ai.models-save": { load: async () => (await aiDesk()).saveAiModels, caps: "full", call: "form" },
  "ai.key-save": { load: async () => (await aiDesk()).saveProviderKey, caps: "full", call: "form" },
  "ai.key-remove": { load: async () => (await aiDesk()).removeProviderKey, caps: "full", call: "form" },
  "ai.provider-toggle": { load: async () => (await aiDesk()).toggleProvider, caps: "full", call: "form" },
  "ai.escalation-resolve": { load: async () => (await aiDesk()).resolveAiEscalation, caps: "full", call: "form" },
  "ai.reply-approve": { load: async () => (await aiDesk()).sendApprovedAiReply, caps: "full", call: "form" },
  "ai.logs-explain": { load: async () => (await aiDesk()).explainAdminLogsNow, caps: "full", call: "none" },
  // Website settings
  "settings.maintenance": { load: async () => (await import("../../admin/app/(protected)/settings/maintenance-actions")).setMaintenance, caps: "full", call: "form" },
  "settings.owner-authority": { load: async () => (await import("../../admin/app/(protected)/settings/owner-authority-actions")).restoreOwnerAuthority, caps: "full", call: "none" },
} satisfies Record<string, WebActionSpec>;

export type WebActionName = keyof typeof WEB_ACTIONS;

export function isWebAction(name: unknown): name is WebActionName {
  return typeof name === "string" && Object.prototype.hasOwnProperty.call(WEB_ACTIONS, name);
}

const FIELD_NAME = /^[A-Za-z][A-Za-z0-9_]{0,40}$/;
const MAX_FIELDS = 120;
const MAX_VALUE = 120_000;

/**
 * The form the website action receives. Only plain strings (or lists of strings
 * for checkbox groups) with simple names; photos arrive as `<name>__staged`
 * keys of files the phone already uploaded to storage.
 */
export function formFromFields(raw: unknown): FormData | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw === undefined ? new FormData() : null;
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > MAX_FIELDS) return null;
  const form = new FormData();
  for (const [name, value] of entries) {
    if (!FIELD_NAME.test(name)) return null;
    const list = Array.isArray(value) ? value : [value];
    if (list.length > 100) return null;
    for (const item of list) {
      if (item === null || item === undefined || item === false) continue;
      if (typeof item !== "string" && typeof item !== "number" && item !== true) return null;
      const text = item === true ? "on" : String(item);
      if (text.length > MAX_VALUE) return null;
      form.append(name, text);
    }
  }
  return form;
}
