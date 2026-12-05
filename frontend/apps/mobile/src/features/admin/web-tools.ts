import type { Ionicons } from "@expo/vector-icons";
import type { AdminCapability } from "./mode";

/**
 * Admin tools that stay on the website (long forms, rich text and file uploads
 * are easier on a big screen). Admin mode links to them; everything a phone is
 * good at — decisions, replies, going live, alerts — is built into the app.
 */
export const WEB_TOOLS: Array<{ label: string; href: string; hint: string; icon: keyof typeof Ionicons.glyphMap; capability: AdminCapability }> = [
  { label: "Newsroom", href: "/newsroom", hint: "Write, edit and publish stories", icon: "newspaper-outline" , capability: "article.create" },
  { label: "Events", href: "/events", hint: "Community event submissions", icon: "calendar-outline" , capability: "events.review" },
  { label: "Who is Who", href: "/people", hint: "People records", icon: "person-outline" , capability: "people.manage" },
  { label: "Ìtàn Ìlú Mi", href: "/itan-ilu-mi/review", hint: "History contributions", icon: "book-outline" , capability: "history.review" },
  { label: "Tourism", href: "/tourism", hint: "Tourism submissions", icon: "map-outline" , capability: "tourism.review" },
  { label: "Radio", href: "/radio", hint: "Programmes and schedule", icon: "radio-outline" , capability: "radio.manage" },
  { label: "Media library", href: "/media", hint: "Photo archive", icon: "images-outline" , capability: "admin.access" },
  { label: "Careers", href: "/careers", hint: "Jobs and applications", icon: "briefcase-outline" , capability: "careers.manage" },
  { label: "Ads", href: "/ads", hint: "Ad carousel", icon: "pricetags-outline" , capability: "advertising.manage" },
  { label: "Roles", href: "/roles", hint: "Staff roles and permissions", icon: "key-outline" , capability: "staff.roles.manage" },
  { label: "Site pages", href: "/site-pages", hint: "About, contact and other pages", icon: "document-text-outline" , capability: "admin.access" },
  { label: "Legal pages", href: "/legal-pages", hint: "Privacy and terms", icon: "shield-outline" , capability: "admin.access" },
  { label: "Analytics", href: "/analytics", hint: "Readers and popular stories", icon: "stats-chart-outline" , capability: "audit.read" },
  { label: "Backups", href: "/backups", hint: "Database backups", icon: "server-outline" , capability: "admin.access" },
  { label: "Storage", href: "/storage", hint: "Space used by photos and files", icon: "folder-open-outline" , capability: "admin.access" },
  { label: "AI assistant", href: "/ai-scheduler", hint: "Autopilot and AI activity", icon: "sparkles-outline" , capability: "admin.access" },
  { label: "Emails", href: "/emails", hint: "Mail delivery and templates", icon: "mail-outline" , capability: "audit.read" },
  { label: "Activity logs", href: "/logs", hint: "Sign-ins and staff actions", icon: "list-outline" , capability: "admin.access" },
  { label: "App problems", href: "/app-problems", hint: "Errors people ran into, sent automatically", icon: "bug-outline" , capability: "audit.read" },
];
