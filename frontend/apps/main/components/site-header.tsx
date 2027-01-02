"use client";

import Link from "./site-link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import type { NavItem } from "../lib/navigation";
import { MOBILE_GROUPS } from "../lib/mobile-navigation";
import LanguageSwitch from "./language-switch";
import { useSiteLanguage } from "../lib/use-site-language";
import { type SiteLanguage, fullNavLabel, navGroupLabel, navLabel } from "../lib/i18n-messages";
import { ArrowRightIcon } from "./icons";
import { clockFace } from "./lagos-live-clock";
import { BrandLockup } from "./brand";
import NotificationCentre from "./notification-centre";
import SiteSearch from "./site-search";
import "./navigation-refinement.css";

const FOCUSABLE = 'a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])';
/** Five destinations in the bar; everything else lives in the "More" panel (DESKTOP_GROUPS). */
const PRIMARY_LINKS = [["/news", "News"], ["/itan-ilu-mi", "Ìtàn Ilú Mi"], ["/business-directory", "Business"], ["/map", "Ably"], ["/radio", "Radio & Live"]] as const;
const DESKTOP_GROUPS = [
  { label: "Community", routes: [["/events", "Events"], ["/who-is-who", "Who is Who"], ["/forum", "Village Square"], ["/broadcasters", "Broadcasters"]] },
  { label: "Discover", routes: [["/tourism", "Tourism"], ["/gallery", "Gallery"], ["/live", "Live video"], ["/careers", "Careers"]] },
  { label: "About", routes: [["/about", "About"], ["/contact", "Contact"], ["/advertise", "Advertise"]] },
] as const;


/** Today's date in Lagos, rendered after mount so a cached page never shows yesterday. */
function TodayInLagos() {
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => { setToday(clockFace(Date.now()).date); }, []);
  // The separator only appears once the date is known, so the bar never starts with a stray dot.
  if (!today) return null;
  return <><span className="site-topbar__date">{today}</span><span aria-hidden="true">·</span></>;
}

function isCurrent(path: string, href: string) {
  return href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
}

export default function SiteHeader({ items }: { items: NavItem[] }) {
  // Cached pages render in English; the visitor's language is read in the browser.
  const lang: SiteLanguage = useSiteLanguage();
  const pathname = usePathname() ?? "/";
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(MOBILE_GROUPS[0]?.label ?? null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const desktopNavRef = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);
  const navItem = useCallback((href: string, fallbackLabel: string): NavItem =>
    items.find((item) => item.href === href) ?? { label: fallbackLabel, href }, [items]);

  const closeDesktopDisclosures = useCallback(() => {
    desktopNavRef.current?.querySelectorAll<HTMLDetailsElement>("details[open]").forEach((details) => {
      details.removeAttribute("open");
    });
  }, []);

  const handleDisclosureToggle = useCallback((event: SyntheticEvent<HTMLDetailsElement>) => {
    if (!event.currentTarget.open) return;
    desktopNavRef.current?.querySelectorAll<HTMLDetailsElement>("details[open]").forEach((details) => {
      if (details !== event.currentTarget) details.removeAttribute("open");
    });
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    menuButtonRef.current?.focus();
  }, []);

  const renderLink = (href: string, label: string, className: string) => {
    const item = navItem(href, label);
    const display = lang === "en" ? label : fullNavLabel(lang, item.href, navLabel(lang, item.href, item.label));
    return <Link className={className} href={item.href} aria-current={isCurrent(pathname, item.href) ? "page" : undefined} key={item.href}>{display}</Link>;
  };

  const renderMobileGroup = (group: typeof MOBILE_GROUPS[number]) => {
    const slug = group.label.toLowerCase().replaceAll(" ", "-");
    const open = openGroup === group.label;
    return (
      <section className="drawer-group" key={group.label} aria-labelledby={`drawer-${slug}`}>
        <h2 id={`drawer-${slug}`}>
          <button
            type="button"
            className="drawer-group__toggle"
            aria-expanded={open}
            aria-controls={`drawer-panel-${slug}`}
            onClick={() => setOpenGroup(open ? null : group.label)}
          >
            {navGroupLabel(lang, group.label)}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
          </button>
        </h2>
        <div id={`drawer-panel-${slug}`} className="drawer-group__panel" data-open={open ? "true" : "false"} inert={!open}>
          <ul data-cols={group.routes.length > 4 ? "3" : "2"}>{group.routes.map(([href, label]) => {
            const item = navItem(href, label);
            return <li key={href}><Link className="drawer-link" href={item.href} aria-current={isCurrent(pathname, item.href) ? "page" : undefined}>{lang === "en" ? label : navLabel(lang, item.href, label)}</Link></li>;
          })}</ul>
        </div>
      </section>
    );
  };

  // The bar tightens once the reader scrolls; one passive listener, state flips only at the edge.
  useEffect(() => {
    let frame = 0;
    const update = () => { frame = 0; setCompact(window.scrollY > 48); };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); if (frame) cancelAnimationFrame(frame); };
  }, []);

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    closeDesktopDisclosures();
    if (drawerOpen) menuButtonRef.current?.focus();
    setDrawerOpen(false);
  }, [pathname, closeDesktopDisclosures, drawerOpen]);

  useEffect(() => {
    const onOutsideDisclosure = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (!desktopNavRef.current?.contains(event.target)) closeDesktopDisclosures();
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const opened = desktopNavRef.current?.querySelector<HTMLDetailsElement>("details[open]");
      if (!opened) return;
      event.preventDefault();
      opened.removeAttribute("open");
      opened.querySelector<HTMLElement>("summary")?.focus();
    };
    document.addEventListener("pointerdown", onOutsideDisclosure);
    document.addEventListener("keydown", onEscape);
    return () => {
      document.removeEventListener("pointerdown", onOutsideDisclosure);
      document.removeEventListener("keydown", onEscape);
    };
  }, [closeDesktopDisclosures]);

  useEffect(() => {
    if (!drawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    let frame = 0;
    let attempts = 0;
    const focusDrawer = () => {
      const first = drawerRef.current?.querySelector<HTMLElement>(FOCUSABLE);
      first?.focus();
      if (first !== document.activeElement && attempts++ < 12) frame = requestAnimationFrame(focusDrawer);
    };
    frame = requestAnimationFrame(focusDrawer);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeDrawer();
        return;
      }
      if (event.key !== "Tab") return;
      const nodes = Array.from(drawerRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
        .filter((node) => node.offsetParent !== null);
      if (!nodes.length) return;
      if (event.shiftKey && document.activeElement === nodes[0]) {
        event.preventDefault();
        nodes[nodes.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === nodes[nodes.length - 1]) {
        event.preventDefault();
        nodes[0].focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [drawerOpen, closeDrawer]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onOutsideDrawer = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (drawerRef.current?.contains(event.target) || menuButtonRef.current?.contains(event.target)) return;
      closeDrawer();
    };
    document.addEventListener("pointerdown", onOutsideDrawer);
    return () => document.removeEventListener("pointerdown", onOutsideDrawer);
  }, [drawerOpen, closeDrawer]);

  return (
    <header className="site-head site-head--home" data-compact={compact ? "true" : undefined}>
      <div className="site-topbar">
        <div className="site-topbar__inner">
          <p className="site-topbar__meta"><TodayInLagos /><span>Epe, Lagos State</span></p>
          <div className="site-topbar__links">
            <Link className="site-topbar__link" href="/radio"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><path d="M4.9 19.1a10 10 0 0 1 0-14.2M19.1 4.9a10 10 0 0 1 0 14.2M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4" /><circle cx="12" cy="12" r="2" /></svg>Listen live</Link>
            <Link className="site-topbar__link" href="/get-the-app"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="3" /><path d="M11 18h2" /></svg>Get the app</Link>
            <LanguageSwitch lang={lang} className="lang-switch--masthead" buttonsOnly />
          </div>
        </div>
      </div>
      <div className="masthead-bar">
        <Link className="nav-brand" href="/"><BrandLockup size={32} />{" "}<span className="home-brand-tagline">The Voice of Epe Division</span><span className="sr-only"> home page</span></Link>
        <nav ref={desktopNavRef} className="site-head__nav" aria-label="Primary navigation">
          <ul className="nav-items">
            {PRIMARY_LINKS.map(([href, label]) => <li key={href}>{renderLink(href, label, "nav-link")}</li>)}
            <li>
              <details className="nav-disclosure nav-more" onToggle={handleDisclosureToggle}>
                <summary className="nav-link" data-active={DESKTOP_GROUPS.some((group) => group.routes.some(([href]) => isCurrent(pathname, href))) ? "true" : undefined}>
                  {lang === "en" ? "More" : "Síwájú"}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                </summary>
                <div className="nav-more__panel">
                  {DESKTOP_GROUPS.map((group) => (
                    <section className="nav-more__group" key={group.label} aria-label={`${group.label} pages`}>
                      <h2>{navGroupLabel(lang, group.label)}</h2>
                      <ul className="nav-disclosure__list">
                        {group.routes.map(([href, label]) => <li key={href}>{renderLink(href, label, "nav-link")}</li>)}
                      </ul>
                    </section>
                  ))}
                  <Link className="nav-more__app" href="/get-the-app"><strong>EPE LAWA app</strong><span>Chats, groups, radio and alerts on your phone.</span></Link>
                </div>
              </details>
            </li>
          </ul>
        </nav>
        <div className="masthead-actions">
          <SiteSearch />
          <NotificationCentre />
          <Link className="header-signin" href="/login">Sign in</Link>
          <Link className="btn-primary header-cta" href="/auth">Join <ArrowRightIcon size={15} aria-hidden="true" /></Link>
          <button
            ref={menuButtonRef}
            className="btn-icon site-head__menu"
            type="button"
            aria-label={drawerOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={drawerOpen}
            aria-controls="site-drawer"
            onClick={() => {
              closeDesktopDisclosures();
              drawerOpen ? closeDrawer() : setDrawerOpen(true);
            }}
          >
            <span className="menu-lines" aria-hidden="true"><span /><span /></span>
          </button>
        </div>
      </div>
      <div className="drawer-root" data-open={drawerOpen ? "true" : "false"} aria-hidden={!drawerOpen} inert={!drawerOpen}>
        <button type="button" className="drawer-scrim" tabIndex={-1} aria-label="Close navigation menu" onClick={closeDrawer} />
        <div ref={drawerRef} id="site-drawer" className="drawer" role="dialog" aria-modal="true" aria-labelledby="site-drawer-title" inert={!drawerOpen}>
          <div className="drawer-heading">
            <div><p id="site-drawer-title">The Voice of Epe Division</p></div>
            <div className="drawer-heading__tools">
            <button className="btn-icon" type="button" aria-label="Close navigation menu" onClick={closeDrawer}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div>
          </div>
          <nav className="drawer-nav" aria-label="All sections">
            {MOBILE_GROUPS.map(renderMobileGroup)}
          </nav>
          <section className="drawer-account" aria-labelledby="drawer-account-title">
            <div className="drawer-account__head"><h2 id="drawer-account-title">Account</h2><LanguageSwitch lang={lang} buttonsOnly /></div>
            <div className="drawer-account__actions">
              {renderLink("/auth", "Create account", "btn-primary")}
              {renderLink("/login", "Sign in", "btn-secondary")}
            </div>
          </section>
          <p className="drawer-foot">Rooted in Epe. Connected everywhere.</p>
        </div>
      </div>
    </header>
  );
}
