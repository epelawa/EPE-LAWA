import type { Ionicons } from "@expo/vector-icons";
import { can, type AdminCapability, type Capabilities } from "./mode";

/**
 * Admin tools that stay on the website (long forms, rich text and file uploads
 * are easier on a big screen). Admin mode links to them; everything a phone is
 * good at — decisions, replies, going live, alerts — is built into the app.
 *
 * Each tool lists the capabilities its website page accepts (any one opens it),
 * the same as the website's staff menu, so nobody is sent to a page that turns
 * them away.
 */
export const WEB_TOOLS: Array<{ label: string; href: string; hint: string; icon: keyof typeof Ionicons.glyphMap; capability: AdminCapability | AdminCapability[] }> = [
  { label: "Newsroom", href: "/newsroom", hint: "Write, edit and publish stories", icon: "newspaper-outline" , capability: ["article.create", "article.review", "article.publish", "article.unpublish"] },
  { label: "Events", href: "/events", hint: "Community event submissions", icon: "calendar-outline" , capability: ["events.review", "article.publish"] },
  { label: "Who is Who", href: "/people", hint: "People records", icon: "person-outline" , capability: "people.manage" },
  { label: "Ìtàn Ìlú Mi", href: "/itan-ilu-mi/review", hint: "History contributions", icon: "book-outline" , capability: "history.review" },
  { label: "Tourism", href: "/tourism", hint: "Tourism submissions", icon: "map-outline" , capability: "tourism.review" },
  { label: "Radio", href: "/radio", hint: "Programmes and schedule", icon: "radio-outline" , capability: "radio.manage" },
  { label: "Media library", href: "/media", hint: "Photo archive", icon: "images-outline" , capability: "site.content" },
  { label: "Careers", href: "/careers", hint: "Jobs and applications", icon: "briefcase-outline" , capability: "careers.manage" },
  { label: "Ads", href: "/ads", hint: "Ad carousel", icon: "pricetags-outline" , capability: "advertising.manage" },
  { label: "Roles", href: "/roles", hint: "Staff roles and permissions", icon: "key-outline" , capability: "staff.roles.manage" },
  { label: "Site pages", href: "/site-pages", hint: "About, contact and other pages", icon: "document-text-outline" , capability: "site.content" },
  { label: "Legal pages", href: "/legal-pages", hint: "Privacy and terms", icon: "shield-outline" , capability: "site.content" },
  { label: "Analytics", href: "/analytics", hint: "Readers and popular stories", icon: "stats-chart-outline" , capability: ["article.publish", "business.review", "moderation.review"] },
  { label: "Backups", href: "/backups", hint: "Database backups", icon: "server-outline" , capability: ["backup.read", "backup.create", "backup.restore"] },
  { label: "Storage", href: "/storage", hint: "Space used by photos and files", icon: "folder-open-outline" , capability: "admin.access" },
  { label: "AI assistant", href: "/ai-scheduler", hint: "Autopilot and AI activity", icon: "sparkles-outline" , capability: "admin.access" },
  { label: "Emails", href: "/emails", hint: "Mail delivery and templates", icon: "mail-outline" , capability: "audit.read" },
  { label: "Activity logs", href: "/logs", hint: "Sign-ins and staff actions", icon: "list-outline" , capability: "admin.access" },
  { label: "App problems", href: "/app-problems", hint: "Errors people ran into, sent automatically", icon: "bug-outline" , capability: "audit.read" },
];

/** The website tools this person can open. */
export function webToolsFor(capabilities: Capabilities) {
  return WEB_TOOLS.filter((tool) => (Array.isArray(tool.capability) ? tool.capability : [tool.capability]).some((capability) => can(capabilities, capability)));
}
