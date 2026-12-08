import Link from "./site-link";
import { BrandLockup } from "./brand";
import NewsletterForm from "./newsletter-form";
import styles from "./news-footer.module.css";
import SiteText from "./site-text";
import { PLAY_STORE_URL } from "../lib/app-store";

/**
 * Site footer (owner brief, 2026-11-29): four calm groups and no repetition.
 *   1. Logo, the one tagline, social icons (icons only).
 *   2. One link list in two columns.
 *   3. Newsletter: heading, one line, the input with its button inside, and a
 *      small Google preferred-source link underneath.
 *   4. Bottom row: copyright, Photo credits, Privacy, Contact. Terms and the
 *      community guidelines stay linked from every information page.
 * The old "Browse topics" list repeated the main links, so it is gone.
 */
const FOOTER_LINKS: ReadonlyArray<readonly [string, string]> = [
  ["/", "Home"],
  ["/news", "News"],
  ["/radio", "Radio"],
  ["/business-directory", "Business Directory"],
  ["/map", "Map"],
  ["/itan-ilu-mi", "\u00cct\u00e0n Il\u00fa Mi"],
  ["/events", "Events"],
];

const SOCIAL: ReadonlyArray<{ href: string; label: string; path: string }> = [
  {
    href: "https://www.facebook.com/people/EPE-LAWA/100092630340226/",
    label: "EPE LAWA on Facebook (opens in a new tab)",
    path: "M13.5 21v-8h2.7l.4-3h-3.1V8.1c0-.9.3-1.5 1.6-1.5h1.7V3.9c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3V10H7.5v3h2.6v8h3.4Z",
  },
  {
    href: "https://www.youtube.com/@EPE_LAWA",
    label: "EPE LAWA on YouTube (opens in a new tab)",
    path: "M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5a2.7 2.7 0 0 0-1.9 1.9A28 28 0 0 0 2 12a28 28 0 0 0 .4 4.8 2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9A28 28 0 0 0 22 12a28 28 0 0 0-.4-4.8ZM10 15.4V8.6l5.8 3.4L10 15.4Z",
  },
];

export default function NewsFooter(_props: { listing?: boolean }) {
  return <footer className={`${styles.listingFooter} site-footer`} aria-label="EPE LAWA site footer">
    <div className={styles.listingInner}>
      <section className={styles.listingIdentity} aria-label="EPE LAWA">
        <Link className={styles.brandLink} href="/" aria-label="EPE LAWA home"><BrandLockup size={42} /></Link>
        <p className={styles.tagline}><SiteText k="footer.tagline" /></p>
        <ul className={styles.socialLinks} aria-label="EPE LAWA on social media">
          {SOCIAL.map((item) => <li key={item.href}>
            <a href={item.href} target="_blank" rel="noopener noreferrer" aria-label={item.label} title={item.label.replace(" (opens in a new tab)", "")}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d={item.path} /></svg>
            </a>
          </li>)}
        </ul>
        <a className={styles.storeBadge} href={PLAY_STORE_URL} rel="noopener">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path fill="currentColor" d="M4.6 2.3c-.3.3-.5.8-.5 1.4v16.6c0 .6.2 1.1.5 1.4l9.2-9.7-9.2-9.7Zm10.6 8.3 2.7-2.8L6.6 1.4l8.6 9.2Zm0 2.8-8.6 9.2 11.3-6.4-2.7-2.8Zm5.6-3.2-2.4-1.4-3 3.2 3 3.2 2.4-1.4c.9-.5.9-1.9 0-3.6Z" /></svg>
          <span><small>Get the app on</small> Google Play</span>
        </a>
      </section>

      <nav className={styles.listingLinks} aria-label="Footer">
        <ul>{FOOTER_LINKS.map(([href, label]) => <li key={href}><Link href={href}>{label}</Link></li>)}</ul>
      </nav>

      <section className={styles.listingNewsletter} aria-labelledby="footer-newsletter-heading">
        <h2 id="footer-newsletter-heading"><SiteText k="footer.newsletter" /></h2>
        <p><SiteText k="footer.newsletterNote" /></p>
        <NewsletterForm id="news-listing-signup" variant="footer" />
        <p className={styles.preferredSource}>
          <a href="https://www.google.com/preferences/source?q=epelawa.com" target="_blank" rel="noopener noreferrer">
            Add us as your verified news source on Google<span aria-hidden="true"> ↗</span><span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      </section>
    </div>

    <div className={styles.listingBottom}>
      <span>© {new Date().getFullYear()} EPE LAWA <span aria-hidden="true">·</span> <span className={styles.company}>Toyin Kawojue Communications</span></span>
      <nav className={styles.legalLinks} aria-label="Legal and site information">
        <Link href="/photo-credits"><SiteText k="footer.photoCredits" /></Link>
        <Link href="/privacy"><SiteText k="footer.privacy" /></Link>
        <Link href="/delete-account"><SiteText k="footer.deleteAccount" /></Link>
        <Link href="/contact">Contact</Link>
      </nav>
    </div>
  </footer>;
}
