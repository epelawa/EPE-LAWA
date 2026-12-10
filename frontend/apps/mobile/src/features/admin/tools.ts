import type { Ionicons } from "@expo/vector-icons";
import { can, type AdminCapability, type Capabilities } from "./mode";

/**
 * Admin tools that used to open the website and are now built into the app.
 * `href` is the website page the tool matches (its capabilities are the same as
 * the website's staff menu, so nobody sees a tool that would turn them away);
 * `screen` is the app screen. Every action on these screens is checked again
 * on the server and in the database.
 */
export const ADMIN_TOOLS: Array<{ label: string; href: string; screen: string; hint: string; icon: keyof typeof Ionicons.glyphMap; capability: AdminCapability | AdminCapability[] }> = [
  { label: "Newsroom", href: "/newsroom", screen: "/admin/newsroom", hint: "Write, edit and publish stories", icon: "newspaper-outline" , capability: ["article.create", "article.review", "article.publish", "article.unpublish"] },
  { label: "Events", href: "/events", screen: "/admin/events", hint: "Community event submissions", icon: "calendar-outline" , capability: ["events.review", "article.publish"] },
  { label: "Who is Who", href: "/people", screen: "/admin/people", hint: "People records", icon: "person-outline" , capability: "people.manage" },
  { label: "Ìtàn Ìlú Mi", href: "/itan-ilu-mi/review", screen: "/admin/history", hint: "History contributions", icon: "book-outline" , capability: "history.review" },
  { label: "Tourism", href: "/tourism", screen: "/admin/tourism", hint: "Tourism submissions", icon: "map-outline" , capability: "tourism.review" },
  { label: "Map places", href: "/map-places", screen: "/admin/map-places", hint: "Epe places the Map AI uses: review, locate, import", icon: "location-outline" , capability: ["map.places.manage", "map.places.import"] },
  { label: "Radio", href: "/radio", screen: "/admin/radio", hint: "Programmes and schedule", icon: "radio-outline" , capability: "radio.manage" },
  { label: "Broadcasters", href: "/broadcasters", screen: "/admin/broadcasters", hint: "DJs and presenters on the public roster", icon: "mic-outline" , capability: "radio.manage" },
  { label: "Media library", href: "/media", screen: "/admin/media", hint: "Photo archive", icon: "images-outline" , capability: "site.content" },
  { label: "Careers", href: "/careers", screen: "/admin/careers", hint: "Jobs and applications", icon: "briefcase-outline" , capability: "careers.manage" },
  { label: "Ads", href: "/ads", screen: "/admin/ads", hint: "Ad carousel", icon: "pricetags-outline" , capability: "advertising.manage" },
  { label: "Roles", href: "/roles", screen: "/admin/roles", hint: "Staff roles and permissions", icon: "key-outline" , capability: "staff.roles.manage" },
  { label: "Site & legal pages", href: "/site-pages", screen: "/admin/pages", hint: "About, privacy, terms and guidelines", icon: "document-text-outline" , capability: "site.content" },
  { label: "Analytics", href: "/analytics", screen: "/admin/analytics", hint: "Readers and popular stories", icon: "stats-chart-outline" , capability: ["article.publish", "business.review", "moderation.review"] },
  { label: "Backups", href: "/backups", screen: "/admin/backups", hint: "Database backups", icon: "server-outline" , capability: ["backup.read", "backup.create", "backup.restore"] },
  { label: "Storage", href: "/storage", screen: "/admin/storage", hint: "Space used by photos and files", icon: "folder-open-outline" , capability: "admin.access" },
  { label: "AI desk", href: "/ai-scheduler", screen: "/admin/ai-desk", hint: "Run now, provider keys, models, schedules, needs you", icon: "hardware-chip-outline" , capability: "admin.access" },
  { label: "AI assistant", href: "/ai-chat", screen: "/admin/ai", hint: "Ask the newsroom AI; confirm its changes", icon: "sparkles-outline" , capability: "admin.access" },
  { label: "Website settings", href: "/settings", screen: "/admin/settings", hint: "Maintenance, what is switched on, scheduled jobs", icon: "settings-outline" , capability: "admin.access" },
  { label: "Emails", href: "/emails", screen: "/admin/emails", hint: "Mail delivery and templates", icon: "mail-outline" , capability: "audit.read" },
  { label: "Activity logs", href: "/logs", screen: "/admin/logs", hint: "Sign-ins and staff actions", icon: "list-outline" , capability: "admin.access" },
  { label: "App problems", href: "/app-problems", screen: "/admin/problems", hint: "Errors people ran into, sent automatically", icon: "bug-outline" , capability: "audit.read" },
];

/** The tools this person can open. */
export function adminToolsFor(capabilities: Capabilities) {
  return ADMIN_TOOLS.filter((tool) => (Array.isArray(tool.capability) ? tool.capability : [tool.capability]).some((capability) => can(capabilities, capability)));
}
