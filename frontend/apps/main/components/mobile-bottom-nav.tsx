"use client";

import Link from "./site-link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { mobileNavigationCurrentState, shouldRenderMobileNavigation } from "../lib/navigation";
import type { MobileNavigationKey } from "../lib/navigation";
import { BellIcon, BookmarkIcon, CompassIcon, HomeIcon, UserIcon } from "./icons";

type Tab = {
  key: MobileNavigationKey;
  href: string;
  label: string;
  Icon: typeof HomeIcon;
};

const DASHBOARD_TABS: Tab[] = [
  { key: "home", href: "/dashboard?tab=home", label: "Home", Icon: HomeIcon },
  { key: "discover", href: "/dashboard?tab=discover", label: "Discover", Icon: CompassIcon },
  { key: "notifications", href: "/dashboard?tab=notifications", label: "Notifications", Icon: BellIcon },
  { key: "saved", href: "/dashboard?tab=saved", label: "Saved", Icon: BookmarkIcon },
  { key: "profile", href: "/dashboard?tab=profile", label: "Profile", Icon: UserIcon },
];

export default function MobileBottomNav() {
  const pathname = usePathname() ?? "/";
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const element = list.current;
    const active = element?.querySelector<HTMLElement>('[aria-current="page"], [aria-current="location"]');
    if (!element || !active) return;
    const elementBox = element.getBoundingClientRect();
    const activeBox = active.getBoundingClientRect();
    const left = element.scrollLeft + activeBox.left - elementBox.left - (elementBox.width - activeBox.width) / 2;
    element.scrollTo({ left: Math.max(0, left), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [pathname, query]);
  if (!shouldRenderMobileNavigation(pathname)) return null;

  return (
    <nav className="mobile-bottom-nav" aria-label="Mobile primary navigation">
      <ul ref={list}>
        {DASHBOARD_TABS.map((tab) => {
          const Icon = tab.Icon;
          const current = mobileNavigationCurrentState(pathname, tab.key, searchParams);
          return (
            <li key={tab.key}>
              <Link className="mobile-bottom-nav__link" href={tab.href} aria-label={tab.label} aria-current={current}>
                <span className="mobile-bottom-nav__icon" aria-hidden="true"><Icon size={20} /></span>
                <span className="mobile-bottom-nav__label">{tab.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
