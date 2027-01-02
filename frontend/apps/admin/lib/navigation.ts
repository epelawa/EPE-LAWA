export type NavGroup = "OVERVIEW" | "MEDIA" | "PEOPLE & WORK" | "SYSTEM";

export type NavItem = {
  label: string;
  href: string;
  hint?: string;
  primary?: boolean;
  external?: boolean;
  /** Marked in the sidebar with a quiet badge; the destination page explains the plan. */
  comingSoon?: boolean;
  group?: NavGroup;
};

export type NavSection = {
  label: NavGroup;
  items: NavItem[];
};

const GROUP_ORDER: NavGroup[] = ["OVERVIEW", "MEDIA", "PEOPLE & WORK", "SYSTEM"];

const overviewPages: NavItem[] = [
  { label: "Dashboard", href: "/", hint: "Real counts and queues", primary: true, group: "OVERVIEW" },
  { label: "Analytics", href: "/analytics", hint: "Reads, clicks and member trends", group: "OVERVIEW" },
];

const mediaPages: NavItem[] = [
  { label: "Media library", href: "/media", hint: "Public photo archive and media records", group: "MEDIA" },
  { label: "Radio", href: "/radio", hint: "Programmes, rights and schedule", primary: true, group: "MEDIA" },
  { label: "Broadcasters", href: "/broadcasters", hint: "On-air roster profiles", group: "MEDIA" },
];

const peopleAndWorkPages: NavItem[] = [
  { label: "Upload Article", href: "/newsroom/new", hint: "Create new article", primary: true, group: "PEOPLE & WORK" },
  { label: "Newsroom", href: "/newsroom", hint: "Articles and editorial review", primary: true, group: "PEOPLE & WORK" },
  { label: "History", href: "/itan-ilu-mi/review", hint: "Private contributions and reviewed publication", group: "PEOPLE & WORK" },
  { label: "Corrections", href: "/corrections", hint: "Reader correction reports", group: "PEOPLE & WORK" },
  { label: "People", href: "/people", hint: "Who is Who records", group: "PEOPLE & WORK" },
  { label: "Businesses", href: "/business-review", hint: "Submissions and verification", group: "PEOPLE & WORK" },
  { label: "Reviews", href: "/business-review/moderation", hint: "Business review moderation", group: "PEOPLE & WORK" },
  { label: "Tourism", href: "/tourism", hint: "Tourism submissions", group: "PEOPLE & WORK" },
  { label: "Map corrections", href: "/map-corrections", hint: "Privately review and verify map suggestions", group: "PEOPLE & WORK" },
  { label: "Map places", href: "/map-places", hint: "Epe gazetteer: villages, facilities, locations, imports", group: "PEOPLE & WORK" },
  { label: "Events", href: "/events", hint: "Community event submissions", group: "PEOPLE & WORK" },
  { label: "Careers", href: "/careers", hint: "Job postings and applications", group: "PEOPLE & WORK" },
  { label: "Ads", href: "/ads", hint: "Businesses shown in the public ad carousel", group: "PEOPLE & WORK" },
  { label: "Listings & plans", href: "/listings", hint: "Listing plans, add-ons and promo codes", group: "PEOPLE & WORK" },
  { label: "Live News", href: "/live", hint: "Go live with Cloudflare Stream and run the breaking ticker", group: "PEOPLE & WORK" },
];

const communityPages: NavItem[] = [
  { label: "Chats", href: "/moderation/chats", hint: "Chat reports, groups, General Group and limits", primary: true, group: "PEOPLE & WORK" },
  { label: "Comments", href: "/moderation/comments", hint: "Edit and remove article comments", group: "PEOPLE & WORK" },
  { label: "Appeals", href: "/appeals", hint: "Member appeals against moderation", group: "PEOPLE & WORK" },
  { label: "Support tickets", href: "/support", hint: "Help requests: reply, assign and close; the AI answers simple ones", group: "PEOPLE & WORK" },
];

const systemPages: NavItem[] = [
  { label: "Members", href: "/members", hint: "Manage member accounts and messages", group: "SYSTEM" },
  { label: "Staff users", href: "/users", hint: "Invite and manage staff accounts", group: "SYSTEM" },
  { label: "Roles", href: "/roles", hint: "Configure staff roles and capabilities", group: "SYSTEM" },
  { label: "Broadcast", href: "/broadcast", hint: "Notify verified members", group: "SYSTEM" },
  { label: "Site pages", href: "/site-pages", hint: "Edit the About page and public page notes", group: "SYSTEM" },
  { label: "Managed content", href: "/managed-content", hint: "Announcements, What’s New, tours and homepage features", group: "SYSTEM" },
  { label: "Legal pages", href: "/legal-pages", hint: "Maintain the Privacy, Terms and Guidelines notes", group: "SYSTEM" },
  { label: "Backups", href: "/backups", hint: "Database backups and restore in R2", group: "SYSTEM" },
  { label: "Storage", href: "/storage", hint: "Space used by the database and files; clean up and compress", group: "SYSTEM" },
  { label: "Settings", href: "/settings", hint: "Maintenance and workspace status", group: "SYSTEM" },
  { label: "Cron Jobs", href: "/settings/cron", hint: "Cron job execution history and monitoring", group: "SYSTEM" },
  { label: "AI Scheduler", href: "/ai-scheduler", hint: "Autopilot, schedule and what the AI may do", primary: true, group: "SYSTEM" },
  { label: "AI chat", href: "/ai-chat", hint: "Ask the AI to act on articles and support tickets", group: "SYSTEM" },
  { label: "AI processes", href: "/ai-processes", hint: "Everything the AI did, skipped or escalated", group: "SYSTEM" },
  { label: "Emails", href: "/emails", hint: "Sent, delivered, bounced, failed and queued account emails", group: "SYSTEM" },
  { label: "Logs", href: "/logs", hint: "Admin sign-ins, actions, devices and locations", group: "SYSTEM" },
  { label: "Operations & errors", href: "/app-problems", hint: "Diagnostics, incident workflow and app/website errors", group: "SYSTEM" },
  { label: "Danger zone", href: "/danger", hint: "Owner only: delete files, backups, content, analytics or paid orders", group: "SYSTEM" },
];

// Combine all pages in order
const allPages: NavItem[] = [
  ...overviewPages,
  ...mediaPages,
  ...peopleAndWorkPages,
  ...communityPages,
  ...systemPages,
];

export function mainNavigation(): NavItem[] {
  return allPages;
}

export function staffNavigation(canManageStaff: boolean): NavItem[] {
  // These two desks enforce the same server authorization check.
  return canManageStaff ? allPages : allPages.filter(({ href }) => href !== "/users" && href !== "/roles");
}

/**
 * What each admin page needs: any one of the listed capabilities. Kept in step
 * with the check each page makes on the server (and the database's own checks),
 * so the menu only shows links a person can actually open.
 *
 * - "admin.access" pages are for full admins: the owner and Super admins.
 * - "staff.roles.manage" pages are the owner's only (staff roles, staff
 *   accounts, the danger zone); admin.access does not open them.
 * - A page missing from this map is for full admins only.
 */
export const itemCapabilities: Record<string, string[]> = {
  "/": [],
  "/dashboard": [],
  "/analytics": ["article.publish", "business.review", "moderation.review"],
  "/newsroom": ["article.create", "article.review", "article.publish", "article.unpublish"],
  "/newsroom/new": ["article.create"],
  "/newsroom/settings": ["article.publish"],
  "/itan-ilu-mi/review": ["history.review"],
  "/radio": ["radio.manage"],
  "/broadcasters": ["radio.manage"],
  "/careers": ["careers.manage"],
  "/corrections": ["article.review"],
  "/moderation/chats": ["moderation.review"],
  "/moderation/comments": ["moderation.review"],
  "/business-review": ["business.review"],
  "/business-review/moderation": ["business.review"],
  "/tourism": ["tourism.review"],
  "/map-corrections": ["map.review"],
  "/map-places": ["map.places.manage", "map.places.import"],
  "/events": ["events.review", "article.publish"],
  "/people": ["people.manage"],
  "/ads": ["advertising.manage"],
  "/listings": ["order.manage"],
  "/live": ["admin.access"],
  "/appeals": ["moderation.review"],
  "/support": ["moderation.review"],
  "/media": ["site.content"],
  "/site-pages": ["site.content"],
  "/managed-content": ["site.content"],
  "/legal-pages": ["site.content"],
  "/backups": ["backup.read", "backup.create", "backup.restore"],
  "/emails": ["audit.read"],
  "/app-problems": ["audit.read"],
  "/settings/cron": ["audit.read"],
  "/members": ["admin.access"],
  "/broadcast": ["admin.access"],
  "/storage": ["admin.access"],
  "/settings": ["admin.access"],
  "/ai-scheduler": ["admin.access"],
  "/ai-chat": ["admin.access"],
  "/ai-processes": ["admin.access"],
  "/logs": ["admin.access"],
  "/users": ["staff.roles.manage"],
  "/roles": ["staff.roles.manage"],
  "/danger": ["staff.roles.manage"],
};

function routePath(route: string): string {
  let path = route.split(/[?#]/)[0] || "/";
  if (path === "/admin") path = "/";
  else if (path.startsWith("/admin/")) path = path.slice("/admin".length);
  if (path.length > 1) path = path.replace(/\/+$/, "");
  return path;
}

/**
 * Whether a staff member may open an admin page. The owner opens everything;
 * Super admins (admin.access) everything except the owner's pages; everyone
 * else the pages their role covers. The database still checks every read and
 * change on its own.
 */
export function routeAllowed(route: string | null | undefined, capabilities: string[]): boolean {
  if (!route) return false;
  const path = routePath(route);
  if (path === "/") return true;
  const match = Object.keys(itemCapabilities)
    .filter((key) => key !== "/" && (path === key || path.startsWith(`${key}/`)))
    .sort((a, b) => b.length - a.length)[0];
  const needed = match ? itemCapabilities[match] : ["admin.access"];
  if (needed.length === 0) return true;
  if (needed.includes("staff.roles.manage")) return capabilities.includes("staff.roles.manage");
  if (capabilities.includes("admin.access")) return true;
  return needed.some((capability) => capabilities.includes(capability));
}

/** Only the links this person can open: the menu is their role's menu, not the full list. */
export function filterNavigationByCapabilities(
  items: NavItem[],
  capabilities: string[]
): NavItem[] {
  return items.filter((item) => item.external || routeAllowed(item.href, capabilities));
}

export function groupedNavigation(items: NavItem[]): NavSection[] {
  return GROUP_ORDER
    .map((label) => ({ label, items: items.filter((item) => item.group === label) }))
    .filter((section) => section.items.length > 0);
}

/** Pages every staff member can reach; used for the public-site link context. */
export function primaryNavigation(items: NavItem[]): NavItem[] {
  return items.filter((item) => item.primary);
}

export const footerNavigation = [
  { label: "Dashboard", href: "/" },
  { label: "Newsroom", href: "/newsroom" },
  { label: "Chat moderation", href: "/moderation/chats" },
  { label: "People", href: "/people" },
];
