import Link from "../site-link";
import styles from "./discover.module.css";

/**
 * Discover, as in the app: one switch between the business directory and Who
 * is Who (the app's Discover tab has the same two segments). Plain links, so
 * each page keeps its own address, search and back button.
 */
export function DiscoverTabs({ current, tone = "light" }: { current: "businesses" | "people"; tone?: "light" | "dark" }) {
  return <nav className={`${styles.tabs} ${tone === "dark" ? styles.dark : ""}`} aria-label="Discover">
    <Link href="/business-directory" className={styles.tab} aria-current={current === "businesses" ? "page" : undefined}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l1.5-5h15L21 9M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0V9ZM5 13v7h14v-7" /></svg>
      Businesses
    </Link>
    <Link href="/who-is-who" className={styles.tab} aria-current={current === "people" ? "page" : undefined}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6" /></svg>
      Who is who
    </Link>
  </nav>;
}

/** "Not sure where something is?" — the app's Discover banner, opening the map assistant. */
export function MapAiBanner() {
  return <Link href="/map" className={styles.banner}>
    <span className={styles.bannerIcon} aria-hidden="true">
      <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10" /><path d="m16.2 7.8-2.1 6.3-6.3 2.1 2.1-6.3 6.3-2.1Z" /></svg>
    </span>
    <span className={styles.bannerCopy}>
      <strong>Not sure where something is?</strong>
      <span>Ask Map AI for routes, fares and nearby places.</span>
    </span>
    <svg className={styles.bannerArrow} aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
  </Link>;
}
