export type NavItem = {
  label: string;
  href: string;
  hint?: string;
  primary?: boolean;
};

const items: NavItem[] = [
  { label: "News", href: "/news", hint: "Trending News", primary: true },
  { label: "Ìtàn Ilú Mi", href: "/itan-ilu-mi", hint: "My Community History", primary: true },
  { label: "Square", href: "/forum", hint: "Village Square chats (in the app)", primary: true },
  { label: "Map", href: "/map", hint: "Map & Navigation", primary: true },
  { label: "Business", href: "/business-directory", hint: "Business Directory", primary: true },
  { label: "Tourism", href: "/tourism", hint: "Historical Sites & Tourism" },
  { label: "Radio", href: "/radio", hint: "EPE LAWA Radio" },
  { label: "Broadcasters", href: "/broadcasters", hint: "On-air radio team" },
  { label: "Events", href: "/events", hint: "Community events calendar" },
  { label: "Who is Who", href: "/who-is-who", hint: "People and public office holders" },
  { label: "About", href: "/about", hint: "About EPE LAWA" },
  { label: "Contact", href: "/contact", hint: "Contact the team" },
  { label: "Advertise", href: "/advertise", hint: "Advertising information" },
  { label: "Careers", href: "/careers", hint: "Jobs for hire" },
];

export function mainNavigation(): NavItem[] {
  return items;
}

export function primaryNavigation(navItems: NavItem[]): NavItem[] {
  return navItems.filter((item) => item.primary);
}

export const footerNavigation: NavItem[] = [
  { label: "Trending News", href: "/news" },
  { label: "Ìtàn Ilú Mi — My Community History", href: "/itan-ilu-mi" },
  { label: "Village Square (chats)", href: "/forum" },
  { label: "Map & Navigation", href: "/map" },
  { label: "Epe Business Directory", href: "/business-directory" },
  { label: "Historical Sites & Tourism", href: "/tourism" },
  { label: "EPE LAWA Radio", href: "/radio" },
  { label: "EPE LAWA Live", href: "/live" },
  { label: "Who is Who in Epe", href: "/who-is-who" },
  { label: "Advertise with EPE LAWA", href: "/advertise" },
];

export type MobileNavigationKey = "home" | "discover" | "saved" | "profile";
export type MobileNavigationCurrent = "page" | "location" | undefined;

function dashboardTab(search: string | URLSearchParams | undefined): string | undefined {
  if (!search) return undefined;
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  return params.get("tab") ?? undefined;
}

function isNewsArticlePath(pathname: string): boolean {
  return /^\/news\/[^/]+\/?$/.test(pathname);
}

export function mobileNavigationCurrentState(
  pathname: string,
  key: MobileNavigationKey,
  search?: string | URLSearchParams,
): MobileNavigationCurrent {
  if (isNewsArticlePath(pathname)) return key === "discover" ? "location" : undefined;
  if (pathname !== "/dashboard") return undefined;
  const tab = dashboardTab(search);
  if (key === "home" && tab !== "discover" && tab !== "saved" && tab !== "profile") return "page";
  if (key === "discover" && tab === "discover") return "page";
  if (key === "saved" && tab === "saved") return "page";
  if (key === "profile" && tab === "profile") return "page";
  return undefined;
}

export function shouldRenderMobileNavigation(pathname: string): boolean {
  return pathname === "/dashboard" || isNewsArticlePath(pathname);
}
