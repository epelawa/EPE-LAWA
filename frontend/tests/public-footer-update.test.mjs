import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const read = (path) => readFile(new URL(`../apps/main/${path}`, import.meta.url), 'utf8');

test('shared public footer and paused signup render consistently across home, News, article and radio routes', async () => {
  const [footer, layout, navigation, home, advertise, listing, article, radio, menu] = await Promise.all(['components/news-footer.tsx','app/layout.tsx','lib/navigation.ts','app/page.tsx','app/advertise/page.tsx','app/news/page.tsx','app/news/[slug]/page.tsx','app/radio/reminders/page.tsx','lib/mobile-navigation.ts'].map(read));
  for (const href of ['/news','/radio','/itan-ilu-mi','/forum','/who-is-who','/map','/business-directory','/tourism','/advertise']) assert.ok(navigation.includes(`href: "${href}"`), href);
  for (const href of ['/about','/contact','/photo-credits','/privacy','/terms']) assert.ok(menu.includes(`"${href}"`), href);
  assert.match(layout, /<NewsFooter listing\s*\/>/);
  assert.match(footer, /<NewsletterForm id="news-listing-signup"/);
  // Owner brief 2026-11-29: one two-column list, in this order, rendered once.
  const order = ["/", "/news", "/radio", "/business-directory", "/map", "/itan-ilu-mi", "/events"].map((href) => footer.indexOf(`["${href}"`));
  assert.ok(order.every((index) => index > 0), 'every footer link is present');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'footer links keep the brief order');
  assert.equal((footer.match(/FOOTER_LINKS\.map/g) ?? []).length, 1);
  assert.doesNotMatch(footer, /QuickLinks/);
  assert.doesNotMatch(home + advertise + listing + article + radio, /<NewsFooter/);
});

test('error page includes accessible retry and decorative artwork with reduced motion support', async () => {
  const page = await read('app/error.tsx');
  const styles = await read('app/page-error.module.css');
  assert.match(page, /aria-hidden="true"/);
  assert.match(page, /onClick=\{\(\) => retryPage\(error, reset, \(\) => window\.location\.reload\(\)\)\}/);
  assert.match(page, /staleAsset \? "Reload page" : "Try again"/);
  assert.match(page, /Unsaved changes on this page may be lost/);
  assert.match(styles, /prefers-reduced-motion:no-preference/);
});

test('footer link list is two columns on every screen with 44px touch targets', async () => {
  const css = await read('components/news-footer.module.css');
  assert.match(css, /\.listingLinks ul \{ display:grid; grid-template-columns:repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(css, /\.listingLinks a \{[^}]*min-height:44px;[^}]*overflow-wrap:anywhere;/);
  assert.doesNotMatch(css, /repeat\(3,minmax\(0,1fr\)\)/);
});

test('footer Google preferred-source is one small link under the newsletter with safe new-tab behaviour', async () => {
  const footer = await read('components/news-footer.tsx');
  const styles = await read('components/news-footer.module.css');
  const newsletter = footer.slice(footer.indexOf('className={styles.listingNewsletter}'), footer.indexOf('</section>', footer.indexOf('className={styles.listingNewsletter}')));
  assert.match(newsletter, /<p className=\{styles\.preferredSource\}>/, 'the link sits inside the newsletter group');
  assert.match(footer, /Add us as your verified news source on Google/);
  assert.doesNotMatch(footer, /googleMark|preferredSourcesButton|Tailor your Search experience/);
  assert.match(footer, /href="https:\/\/www\.google\.com\/preferences\/source\?q=epelawa\.com" target="_blank" rel="noopener noreferrer"/);
  assert.doesNotMatch(footer, /epelawa\.ng/);
  assert.match(footer, /\(opens in a new tab\)/);
  assert.match(styles, /\.preferredSource \{ margin:2px 0 0; font-size:\.78rem; \}/);
  assert.match(styles, /\.preferredSource a:focus-visible/);
});
