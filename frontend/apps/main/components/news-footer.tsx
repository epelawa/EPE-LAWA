import Link from "next/link";
import { BrandLockup } from "./brand";
import NewsletterForm from "./newsletter-form";
import styles from "./news-footer.module.css";
import { readSiteLanguage, t } from "../lib/i18n";
import LanguageSwitch from "./language-switch";

/** Six links, per the owner brief: the essential pages, not every route in the site. */
const quickLinks: ReadonlyArray<readonly [string, string]> = [
  ["/", "Home"],
  ["/news", "News"],
  ["/itan-ilu-mi", "\u00cct\u00e0n Il\u00fa Mi \u2014 My Community History"],
  ["/radio", "Radio"],
  ["/business-directory", "Business Directory"],
  ["/map", "Map & Navigation"],
];
function QuickLinks() { return <nav aria-label="Quick links"><ul className={styles.quickLinks}>{quickLinks.map(([href, label]) => <li key={href}><Link href={href}>{label}</Link></li>)}</ul></nav>; }

/** One news section (owner, turn 26): Epe Division only, so the footer links places, not categories. */
const EPE_LINKS: ReadonlyArray<readonly [string, string]> = [["/news", "Epe Division news"], ["/map", "Map of Epe"], ["/business-directory", "Businesses in Epe"], ["/events", "Events"]];

export default async function NewsFooter({ listing = false }: { listing?: boolean }) {
  const lang = await readSiteLanguage();
  if (listing) return <footer className={`${styles.listingFooter} site-footer`} aria-label="EPE LAWA news footer">
    <div className={styles.listingInner}>
      <section className={styles.listingIdentity}>
        <Link className={styles.brandLink} href="/" aria-label="EPE LAWA home"><BrandLockup size={42} /></Link>
        <p>Stories that connect us to Epe and each other.</p>
        <div className={styles.socialLinks} aria-label="EPE LAWA social media">
          <a href="https://www.facebook.com/people/EPE-LAWA/100092630340226/" target="_blank" rel="noopener noreferrer" aria-label="EPE LAWA on Facebook (opens in a new tab)"><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 21v-8h2.7l.4-3h-3.1V8.1c0-.9.3-1.5 1.6-1.5h1.7V3.9c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3V10H7.5v3h2.6v8h3.4Z"/></svg> Facebook ↗</a>
          <a href="https://www.youtube.com/@EPE_LAWA" target="_blank" rel="noopener noreferrer" aria-label="EPE LAWA on YouTube (opens in a new tab)"><svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5a2.7 2.7 0 0 0-1.9 1.9A28 28 0 0 0 2 12a28 28 0 0 0 .4 4.8 2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9A28 28 0 0 0 22 12a28 28 0 0 0-.4-4.8ZM10 15.4V8.6l5.8 3.4L10 15.4Z"/></svg> YouTube ↗</a>
        </div>
      </section>
      <section className={`${styles.listingColumn} ${styles.listingQuick}`}><h2>{t(lang, "footer.quickLinks")}</h2><QuickLinks /></section>
      <section className={styles.listingColumn}><h2>{t(lang, "footer.browseTopics")}</h2><nav aria-label="Epe Division">{EPE_LINKS.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)}</nav></section>
      <section className={styles.preferredSources} aria-labelledby="preferred-sources-heading">
        <div className={styles.preferredSourcesCopy}>
          <h2 id="preferred-sources-heading"><span className={styles.googleMark} aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26"><path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.66-.22-2.45H12v4.64h6.46a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.56-5.17 3.56-8.82z" /><path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.91l-3.88-3c-1.08.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.72-4.96H1.27v3.1A12 12 0 0 0 12 24z" /><path fill="#FBBC05" d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.27a12 12 0 0 0 0 10.76l4.01-3.1z" /><path fill="#EA4335" d="M12 4.77c1.76 0 3.35.61 4.6 1.8l3.44-3.44C17.95 1.16 15.24 0 12 0A12 12 0 0 0 1.27 6.62l4.01 3.1C6.22 6.88 8.87 4.77 12 4.77z" /></svg></span>Add us as your verified news source on Google</h2>
          <p>Choose EPE LAWA as a preferred source and Search shows our reporting first.</p>
        </div>
        <a className={styles.preferredSourcesButton} href="https://www.google.com/preferences/source?q=epelawa.com" target="_blank" rel="noopener noreferrer" aria-label="Choose EPE LAWA in Google Source preferences (opens in a new tab)">
          <span>Choose EPE LAWA in Google Source preferences</span>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17 17 7M7 7h10v10" /></svg>
        </a>
      </section>
      <section className={styles.listingNewsletter} aria-labelledby="footer-newsletter-heading"><h2 id="footer-newsletter-heading">{t(lang, "footer.newsletter")}</h2><p>{t(lang, "footer.newsletterNote")}</p><NewsletterForm id="news-listing-signup" variant="footer" /></section>
    </div>
    <div className={styles.listingBottom}><span>© {new Date().getFullYear()} EPE LAWA</span><span>{t(lang, "footer.tagline")}</span><Link href="/photo-credits">{t(lang, "footer.photoCredits")}</Link><Link href="/privacy">{t(lang, "footer.privacy")}</Link><Link href="/terms">{t(lang, "footer.terms")}</Link><Link href="/guidelines">Guidelines</Link><LanguageSwitch lang={lang} /></div>
  </footer>;
  return (
    <footer className={styles.footer} aria-label="EPE LAWA site footer">
      <div className={styles.inner}>
        <section className={styles.identity} aria-label="EPE LAWA">
          <Link className={styles.brandLink} href="/" aria-label="EPE LAWA home"><BrandLockup size={42} /></Link>
          <p>Local reporting and community information from Epe, Lagos State.</p>
        </section>
        <section className={styles.column}>
          <h2>{t(lang, "footer.quickLinks")}</h2>
          <QuickLinks />
        </section>
        <section className={styles.column}>
          <h2>Epe Division</h2>
          <nav aria-label="Epe Division"><ul>
            {EPE_LINKS.map(([href, label]) => <li key={href}><Link href={href}>{label}</Link></li>)}
          </ul></nav>
        </section>
        <section className={`${styles.column} ${styles.newsletter}`}>
          <h2>{t(lang, "footer.newsletter")}</h2>
          <p>{t(lang, "footer.newsletterNote")}</p>
          <NewsletterForm id="news-footer-signup" variant="footer" />
        </section>
      </div>
      <div className={styles.bottom}>
        <span>© {new Date().getFullYear()} EPE LAWA. All rights reserved.</span>
        <span>{t(lang, "footer.tagline")}</span>
        <nav className={styles.legalLinks} aria-label="Legal and site information">
          <Link href="/privacy">{t(lang, "footer.privacy")}</Link>
          <Link href="/terms">{t(lang, "footer.terms")}</Link>
          <Link href="/guidelines">Guidelines</Link>
          <Link href="/photo-credits">{t(lang, "footer.photoCredits")}</Link>
        </nav>
        <LanguageSwitch lang={lang} />
      </div>
    </footer>
  );
}
