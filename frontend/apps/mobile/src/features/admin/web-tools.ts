import type { Ionicons } from "@expo/vector-icons";

/**
 * Admin tools that stay on the website (long forms, rich text and file uploads
 * are easier on a big screen). Admin mode links to them; everything a phone is
 * good at — decisions, replies, going live, alerts — is built into the app.
 */
export const WEB_TOOLS: Array<{ label: string; href: string; hint: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { label: "Newsroom", href: "/newsroom", hint: "Write, edit and publish stories", icon: "newspaper-outline" },
  { label: "Events", href: "/events", hint: "Community event submissions", icon: "calendar-outline" },
  { label: "Who is Who", href: "/people", hint: "People records", icon: "person-outline" },
  { label: "Ìtàn Ìlú Mi", href: "/itan-ilu-mi/review", hint: "History contributions", icon: "book-outline" },
  { label: "Tourism", href: "/tourism", hint: "Tourism submissions", icon: "map-outline" },
  { label: "Radio", href: "/radio", hint: "Programmes and schedule", icon: "radio-outline" },
  { label: "Media library", href: "/media", hint: "Photo archive", icon: "images-outline" },
  { label: "Careers", href: "/careers", hint: "Jobs and applications", icon: "briefcase-outline" },
  { label: "Ads", href: "/ads", hint: "Ad carousel", icon: "pricetags-outline" },
  { label: "Roles", href: "/roles", hint: "Staff roles and permissions", icon: "key-outline" },
  { label: "Site pages", href: "/site-pages", hint: "About, contact and other pages", icon: "document-text-outline" },
  { label: "Legal pages", href: "/legal-pages", hint: "Privacy and terms", icon: "shield-outline" },
  { label: "Analytics", href: "/analytics", hint: "Readers and popular stories", icon: "stats-chart-outline" },
  { label: "Backups", href: "/backups", hint: "Database backups", icon: "server-outline" },
  { label: "Storage", href: "/storage", hint: "Space used by photos and files", icon: "folder-open-outline" },
  { label: "AI assistant", href: "/ai-scheduler", hint: "Autopilot and AI activity", icon: "sparkles-outline" },
  { label: "Emails", href: "/emails", hint: "Mail delivery and templates", icon: "mail-outline" },
  { label: "Activity logs", href: "/logs", hint: "Sign-ins and staff actions", icon: "list-outline" },
];
