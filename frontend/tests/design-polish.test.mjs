import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("homepage audit: one tagline, one hero CTA, shortcut stubs after the hero, legal pages in the footer", () => {
  const i18n = read("frontend/apps/main/lib/i18n-messages.ts");
  const page = read("frontend/apps/main/app/page.tsx");
  const header = read("frontend/apps/main/components/site-header.tsx");
  const footer = read("frontend/apps/main/components/news-footer.tsx");
  const homeCss = read("frontend/apps/main/app/home.css");
  const heroCss = read("frontend/apps/main/app/home.css");

  assert.match(i18n, /"home\.title\.line1": "The Voice of"/);
  assert.match(i18n, /"home\.title\.line2": "Epe Division"/);
  assert.doesNotMatch(i18n, /home\.community\.emphasis/);
  assert.match(i18n, /"home\.community\.title1": "Add your town's history"/);
  assert.doesNotMatch(page, /<em>|home-hero__secondary/);
  assert.doesNotMatch(heroCss, /\.home-hero__secondary/);
  assert.match(page, /home-hero__actions/);
  const heroSection = page.slice(page.indexOf('home-hero'), page.indexOf('</HeroCarousel>'));
  assert.equal([...heroSection.matchAll(/btn-primary/g)].length, 1, "hero keeps exactly one primary CTA");

  assert.match(page, /<nav className="home-shortcuts" aria-label="Explore EPE LAWA">/);
  assert.equal([...page.matchAll(/home\.shortcut\./g)].length, 6, "six shortcut stubs after the hero");
  assert.match(homeCss, /\.home-shortcuts \{ display: grid; grid-template-columns: repeat\(6, minmax\(0, 1fr\)\)/);
  assert.match(homeCss, /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.home-shortcuts a \{ transition: none; \}/);

  assert.match(header, /label: "About", routes: \[\["\/about", "About"\], \["\/contact", "Contact"\], \["\/advertise", "Advertise"\]\]/);
  // Owner brief 2026-11-29: the bottom row is © · Photo credits · Privacy · Contact; Terms and
  // Guidelines stay linked from every information page.
  assert.match(footer, /\/photo-credits[\s\S]*\/privacy[\s\S]*\/contact/);
  const info = read("frontend/apps/main/components/information-page.tsx");
  assert.match(info, /href="\/guidelines"[\s\S]*href="\/terms"/);
  assert.doesNotMatch(footer, /MOBILE_GROUPS/);
  assert.doesNotMatch(footer, /LanguageSwitch/, "the EN\/YO switch lives in the hamburger drawer, not the footer");
});

test("homepage audit: brand spelling, Itan gloss, preloader removal, hreflang and sitemap hints", () => {
  const layout = read("frontend/apps/main/app/layout.tsx");
  const sponsor = read("frontend/apps/main/components/sponsor-slot.tsx");
  const itan = read("frontend/apps/main/app/itan-ilu-mi/page.tsx");
  const metadata = read("frontend/apps/main/lib/metadata.ts");
  const sitemap = read("frontend/apps/main/app/sitemap.ts");
  const publicCss = read("frontend/apps/main/app/globals.css");

  assert.match(layout, /Who is Who for Epe Division/);
  assert.doesNotMatch(layout, /Who-is-Who/);
  assert.doesNotMatch(sponsor, /Epe LAWA/);
  const keywordList = layout.match(/const keywords = \[([\s\S]*?)\];/)?.[1] ?? "";
  assert.ok(keywordList.split(",").length >= 50, "at least 50 brand/area search variants are listed");
  assert.match(itan, /\u00cct\u00e0n Il\u00fa Mi \u2014 My Community History/);
  assert.doesNotMatch(publicCss, /site-preloader|epe-tidegate-orbit/);
  assert.match(metadata, /languages: \{ en: path, "x-default": path \}/);
  assert.match(sitemap, /changeFrequency: STATIC_PAGE_META\[pathname\]\.changeFrequency/);
  assert.match(sitemap, /priority: STATIC_PAGE_META\[pathname\]\.priority/);
});

test("public shell stays light and the all-viewport drawer is account-only", () => {
  const header = read("frontend/apps/main/components/site-header.tsx");
  const menu = read("frontend/apps/main/lib/mobile-navigation.ts");
	const layout = read("frontend/apps/main/app/layout.tsx");
	const brand = read("frontend/apps/main/components/brand.tsx");
  const staffBrand = read("frontend/apps/admin/components/brand.tsx");
  const footer = read("frontend/apps/main/components/site-footer.tsx");
  const newsFooter = read("frontend/apps/main/components/news-footer.tsx");
  const newsletter = read("frontend/apps/main/components/newsletter-form.tsx");
  const home = read("frontend/apps/main/app/page.tsx");
  const heroCarousel = read("frontend/apps/main/components/hero-carousel.tsx");
  const navCss = read("frontend/apps/main/components/navigation-refinement.css");
  const heroManifest = JSON.parse(read("frontend/apps/main/lib/hero-images.json"));
  const mastheadActions = header.match(/<div className="masthead-actions">([\s\S]*?)<\/div>/)?.[1] ?? "";

	assert.match(layout, /<html lang="en" data-theme="light" data-scroll-behavior="smooth" style=\{\{ colorScheme: "light" \}\} suppressHydrationWarning>/);
  assert.doesNotMatch(header, /ThemeToggle|Appearance|appearance|Member dashboard/);
	assert.doesNotMatch(mastheadActions, /ThemeToggle/);
	assert.match(header, /renderLink\("\/auth", "Create account", "btn-primary"\)/);
	assert.match(header, /renderLink\("\/login", "Sign in", "btn-secondary"\)/);
  assert.match(navCss, /\.site-head__menu\s*\{[^}]*display:inline-flex/);
  assert.match(header, /MOBILE_GROUPS\.map\(renderMobileGroup\)/);
  for (const group of ["Read", "Community", "Explore", "EPE LAWA"]) assert.match(menu, new RegExp(`label: "${group}"`));
  assert.match(navCss, /\.drawer-group__panel > ul/);
  assert.doesNotMatch(navCss, /\.drawer-list|\.drawer-foot-links/);
	assert.match(header, /<BrandLockup size=\{32\} \/>/);
  assert.match(header, /<span className="home-brand-tagline">The Voice of Epe Division<\/span>/);
  assert.doesNotMatch(brand + staffBrand + footer, /Epe Division|brand__place|brand-lockup__tagline|showPlace/);
  assert.match(home, /<HeroCarousel>/, "homepage logo hero exists");
  assert.match(home, /"home.title.line1"/);
  assert.doesNotMatch(home, /home-hero__brand/);
  assert.match(home, /href="\/news" className="btn-primary">\{t\(lang, "home.cta.news"\)\}/);
  assert.doesNotMatch(home, /Stories worth knowing|History worth keeping|Places worth finding|People worth connecting|home-topics/);
  assert.equal(heroManifest.length, 54);
  assert.deepEqual(heroManifest.slice(0, 2).map((slide) => slide.slug), ["new-epe-road", "fish-statue-epe"]);
  assert.equal(new Set(heroManifest.map((slide) => slide.source)).size, 54);
  assert.match(heroCarousel, /HERO_SLIDES = heroImages/);
  assert.match(heroCarousel, /setTimeout|setInterval|ROTATION_DELAY/);
  assert.match(heroCarousel, /prefers-reduced-motion/);
  assert.match(heroCarousel, /aria-roledescription="slide"/);
  assert.doesNotMatch(heroCarousel, /home-hero__caption|home-hero__credit|home-hero__slide-label|home-hero__counter|Photo by <a/);
  assert.doesNotMatch(heroCarousel, /Epe Division|The voice of Epe Division/i);
  assert.doesNotMatch(home, /home-hero__quicknav|Quick access to EPE LAWA features|Explore sections/);
  assert.match(header, /The Voice of Epe Division/);
  assert.match(header, /addEventListener\("pointerdown", onOutsideDrawer\)/);
  assert.match(newsFooter, /<NewsletterForm id="news-listing-signup" variant="footer" \/>/);
  assert.match(newsFooter, /"footer.tagline"/);
  assert.match(newsletter, /temporarily unavailable/);
  assert.match(newsletter, /disabled/);
  assert.match(navCss, /\.drawer\s*\{[^}]*width:min\(380px,calc\(100vw - 72px\)\)/);
  assert.match(navCss, /\.drawer-account__actions\s*\{[^}]*display:\s*grid/);
});

test("editorial dot decorations are gone and footer links stay split on mobile", () => {
  const css = read("frontend/apps/main/app/globals.css");
  assert.doesNotMatch(css, /\.ui-eyebrow::before|\.home-topics span::before/);
  assert.match(css, /\.footer-columns \{ grid-template-columns: repeat\(2,minmax\(0,1fr\)\); gap: 16px;/);
});

test("owner-approved cobalt palette is consistent across light/dark apps and shared UI", () => {
  const main = read("frontend/apps/main/app/globals.css");
  const admin = read("frontend/apps/admin/app/globals.css");
  const shared = read("frontend/packages/ui/src/tokens.css");
  const sharedCss = read("frontend/packages/ui/src/ui.css");
  const statusPage = read("frontend/apps/main/app/status/[code]/route.ts");
  const palette = ["#0A1023", "#17264A", "#294B91", "#477FE0", "#A7C5F5", "#F1F4FA", "#A6B2C5", "#293650"];
  const statusPalette = ["#0A1023", "#294B91", "#477FE0", "#F1F4FA"];

  for (const color of palette) {
    assert.ok(main.includes(color), `public app is missing ${color}`);
    assert.ok(admin.includes(color), `staff app is missing ${color}`);
    assert.ok(shared.includes(color), `shared tokens are missing ${color}`);
  }
  for (const color of statusPalette) assert.ok(statusPage.includes(color), `status page is missing ${color}`);
  assert.match(main, /--primary: 218\.04 71\.16% 57\.84%;[\s\S]*?--primary-foreground: 225\.6 55\.56% 8\.82%;/);
  assert.match(main, /--link: 220\.38 55\.91% 36\.47%/);
  assert.match(admin, /--link: 220\.38 55\.91% 36\.47%/);
  assert.match(sharedCss, /var\(--primary-foreground,225\.6 55\.56% 8\.82%\)/);
  assert.match(main, /--ui-success: #26614a/);
  assert.match(main, /--ui-warning: #805d18/);
  assert.match(main, /--ui-danger: #a73545/);
  assert.doesNotMatch(main + admin + statusPage, /#(?:60436d|3f2b49|faf9f6|29242d|dbe8ad|c8c1cc|504955|6e6873|e4dee8)\b/i);
});

test("Tidegate loaders: public app ships no preloader, admin keeps its loader", () => {
  const staffMotion = read("frontend/apps/admin/components/site-motion.tsx");
  const publicLayout = read("frontend/apps/main/app/layout.tsx");
  const staffLayout = read("frontend/apps/admin/app/layout.tsx");
  const directoryLoading = read("frontend/apps/main/app/business-directory/directory-loading.tsx");
  const staffProtectedLoading = read("frontend/apps/admin/app/(protected)/loading.tsx");
  const publicCss = read("frontend/apps/main/app/globals.css");
  const staffCss = read("frontend/apps/admin/app/globals.css");

  assert.doesNotMatch(staffMotion, /IntersectionObserver|scrollReveal|has-scroll-reveal/);
  assert.match(staffMotion, /TidegateSpinner/);
  assert.doesNotMatch(publicLayout, /SiteMotion|site-preloader/);
  assert.doesNotMatch(staffLayout, /<SiteMotion\s*\/>/);
  assert.match(directoryLoading, /BusinessCardSkeleton/);
  assert.match(staffProtectedLoading, /TidegateSpinner/);
  assert.doesNotMatch(publicCss, /epe-tidegate-orbit|site-preloader|epe-preloader-guard/);
  assert.match(publicCss, /prefers-reduced-motion:\s*reduce/);
  assert.doesNotMatch(publicCss, /has-scroll-reveal|data-scroll-reveal/);
  assert.match(staffCss, /epe-tidegate-orbit/);
  assert.doesNotMatch(staffCss, /has-scroll-reveal|data-scroll-reveal/);
  assert.match(staffCss, /prefers-reduced-motion:\s*reduce/);
});

test("home sections paint immediately: no scroll-triggered reveal machinery", () => {
  const homeSections = read("frontend/apps/main/components/home-sections.tsx");
  assert.doesNotMatch(homeSections, /from "\.\/reveal"|IntersectionObserver|data-visible/);
  assert.match(homeSections, /home-section-reveal/);
  const publicCss = read("frontend/apps/main/app/globals.css");
  assert.doesNotMatch(publicCss, /\.reveal\b|\.reveal\[/);
  const homeCss = read("frontend/apps/main/app/home.css");
  assert.doesNotMatch(homeCss, /data-visible|animation-timeline/);
});

test("primary buttons use a rounded-rectangle radius, not pills, and stay compact", () => {
  const publicCss = read("frontend/apps/main/app/globals.css");
  const buttonRule = publicCss.match(/\.btn-primary,\.btn-secondary,\.btn-ghost \{[^}]*\}/)?.[0] ?? "";
  assert.match(buttonRule, /border-radius: var\(--ep-radius-md\)/);
  assert.doesNotMatch(buttonRule, /--ep-radius-pill/);
  assert.match(buttonRule, /padding: var\(--ep-space-2\) var\(--ep-space-4\)/, "buttons are compact: 8px/16px padding, not the old 12px/24px");
  const plainButton = publicCss.match(/button:not\(\[class\]\) \{[^}]*\}/)?.[0] ?? "";
  assert.match(plainButton, /border-radius: var\(--ep-radius-md\)/);
  assert.match(plainButton, /padding: var\(--ep-space-2\) var\(--ep-space-4\)/);
  const iconButton = publicCss.match(/\.btn-icon \{[^}]*\}/)?.[0] ?? "";
  assert.match(iconButton, /border-radius: var\(--ep-radius-md\)/);
  const footer = read("frontend/apps/main/components/news-footer.tsx");
  assert.match(footer, /preferences\/source\?q=epelawa\.com/, 'the preferred-source link points at the real domain');
  assert.doesNotMatch(footer, /epelawa\.ng/);
  assert.match(footer, /Add us as your verified news source on Google/);
  assert.doesNotMatch(footer, /Tailor your Search experience/, 'the Google boilerplate copy is gone');
});

test("site footer uses flat surfaces and rounded rectangles, not pills or gradients", () => {
  const footerCss = read("frontend/apps/main/components/news-footer.module.css");
  const newsletterCss = read("frontend/apps/main/components/newsletter-unavailable.module.css");
  const publicCss = read("frontend/apps/main/app/globals.css");

  assert.match(footerCss, /\.listingFooter \{ background:#17264A; color:#eef4ff; \}/);
  assert.doesNotMatch(footerCss, /linear-gradient/);
  const social = footerCss.match(/\.socialLinks a \{[^}]*\}/)?.[0] ?? "";
  assert.match(social, /border-radius:12px/);
  assert.doesNotMatch(social, /999px/);
  // Fewer dividers: only the bottom row keeps a faint rule; the newsletter button is the one accent.
  assert.equal((footerCss.match(/border-top:/g) ?? []).length, 1);
  // T146: the one-off yellow is gone; the button uses the site's primary blue.
  assert.match(footerCss, /button\[type="submit"\]\)[^{]*\{ background:var\(--ep-primary, #477FE0\); color:var\(--ep-primary-fg, #0A1023\); \}/);
  assert.doesNotMatch(footerCss, /#F2B33D/i);
  assert.match(footerCss, /\.listingLinks a \{[^}]*color:#aebbd2;/);
  assert.match(footerCss, /\.listingNewsletter h2 \{ margin:0; color:#fff;/);

  for (const css of [newsletterCss]) {
    assert.doesNotMatch(css, /border-radius:\s*999px/);
    assert.match(css, /border-radius:12px/);
  }
  const langSwitch = publicCss.match(/\.lang-switch \{[^}]*\}/)?.[0] ?? "";
  assert.match(langSwitch, /border-radius: 12px/);
  assert.doesNotMatch(langSwitch, /999px/);
});

test("news landing drops kickers, pills, gradients and staggered load reveals", () => {
  const listing = read("frontend/apps/main/app/news/listing.module.css");
  const page = read("frontend/apps/main/app/news/page.tsx");

  assert.doesNotMatch(listing, /999px|newsroom-rise|linear-gradient/);
  assert.doesNotMatch(listing, /\.kicker/);
  assert.doesNotMatch(page, /styles\.kicker|Latest reporting<\/p>/);
  assert.match(listing, /\.searchSummary \{ display: inline-flex; min-height: 48px;[\s\S]*?border-radius: 12px;/);
  assert.match(listing, /\.categoryLink \{ display: inline-flex; min-height: 48px;[\s\S]*?border-radius: 12px;/);
  assert.match(listing, /\.imageFallback \{ display: grid; width: 100%; height: 100%; min-height: 150px; place-items: center; background: #e9f0fb;/);
  assert.match(listing, /\.filterBar \{ position: relative; z-index: 2;[\s\S]*?background:#f6f9fe; \}/);
  assert.match(listing, /\.filterTools \.newsSearchForm input \{ min-height:42px; border-radius:12px; \}/);
  assert.match(listing, /\.filterTools \.newsSearchForm button \{ min-height:42px; padding:9px 16px; border-radius:12px; \}/);
});

test("article page controls are rounded rectangles, not pills", () => {
  const article = read("frontend/apps/main/app/news/[slug]/article.module.css");

  assert.doesNotMatch(article, /999px/);
  assert.doesNotMatch(article, /linear-gradient/);
  assert.match(article, /\.topBar \{ position: sticky;[\s\S]*?border-radius: 14px;/);
  assert.match(article, /\.iconControl \{[\s\S]*?border-radius: 12px;/);
  assert.match(article, /\.shareButton \{[\s\S]*?border-radius: 12px;/);
  assert.match(article, /\.category \{[\s\S]*?border-radius: 8px;/);
  assert.match(article, /\.breaking \{[\s\S]*?border-radius: 8px;/);
  assert.match(article, /\.hashtag \{[\s\S]*?border-radius: 12px;/);
  assert.match(article, /\.pill \{[\s\S]*?border-radius: 12px;/);
});

test("comment controls are rounded rectangles, not pills", () => {
  const news = read("frontend/apps/main/app/news/news.module.css");
  const thread = read("frontend/apps/main/app/news/comment-thread-view.tsx");

  const badge = news.match(/\.commentCountBadge \{[^}]*\}/)?.[0] ?? "";
  assert.match(badge, /border-radius: 12px;/);
  assert.doesNotMatch(badge, /999px/);
  const vote = news.match(/\.commentVoteButton \{[^}]*\}/)?.[0] ?? "";
  assert.match(vote, /border-radius: 12px;/);
  assert.match(thread, /styles\.commentCountBadge/);
  assert.doesNotMatch(thread, /commentCountPill/);
});

test("modal focus is a soft rounded ring, never a square outline", () => {
  const globals = read("frontend/apps/main/app/globals.css");
  assert.match(globals, /:where\(\[role="dialog"\], \[aria-modal="true"\], dialog\[open\]\) :where\(a, button, input, select, textarea, summary\):focus-visible \{ outline: none; box-shadow: 0 0 0 3px rgb\(71 127 224 \/ \.38\); \}/);

  const onboarding = read("frontend/apps/main/components/push-onboarding.module.css");
  assert.doesNotMatch(onboarding, /box-shadow: 0 0 0 3px #477fe0/, "the focused heading carries no square blue box");
  assert.match(onboarding, /\.title:focus, \.title:focus-visible \{ outline: none; box-shadow: none; border-radius: 6px; \}/);
  assert.doesNotMatch(onboarding, /outline: 3px solid/, "no square outlines remain in the notification modal");
  const centre = read("frontend/apps/main/components/notification-centre.module.css");
  assert.doesNotMatch(centre, /outline: 3px solid/);
  const support = read("frontend/apps/main/components/floating-support.module.css");
  assert.doesNotMatch(support, /outline:3px solid/);
  const sponsor = read("frontend/apps/main/components/sponsor-popup.module.css");
  assert.doesNotMatch(sponsor, /outline: 2px solid/);
  const mapAssistant = read("frontend/apps/main/app/map/map-assistant.module.css");
  assert.doesNotMatch(mapAssistant, /\.history(Clear|Close|Item):focus-visible \{ outline: \d/, "the map history dialog uses the rounded ring too");
});

test("the notification onboarding card is compact", () => {
  const onboarding = read("frontend/apps/main/components/push-onboarding.module.css");
  const card = onboarding.match(/\.card \{[^}]*\}/)?.[0] ?? "";
  assert.match(card, /gap: 10px;/);
  assert.match(card, /padding: 22px 26px 18px;/);
  const brand = onboarding.match(/\.brandMark, \.badge \{[^}]*\}/)?.[0] ?? "";
  assert.match(brand, /width: 44px;/);
  assert.match(brand, /height: 44px;/);
  assert.match(onboarding, /font-size: clamp\(1\.18rem, 3\.6vw, 1\.42rem\);/, "the title scale is one step smaller");
  const cta = onboarding.match(/\.cta \{[^}]*\}/)?.[0] ?? "";
  assert.match(cta, /min-height: 46px;/);
  const mobile = onboarding.match(/@media \(max-width: 600px\) \{[\s\S]*?\n\}\n/)?.[0] ?? "";
  assert.match(mobile, /padding: 18px 20px max\(18px, env\(safe-area-inset-bottom\)\);/, "the mobile card is shorter too");
});

test("homepage shortcut tiles keep their colour gradients (client request)", () => {
  const homeCss = read("frontend/apps/main/app/home.css");
  for (const gradient of ["#2458b1, #071d49", "#258052, #075235", "#7956ad, #493274", "#b9582b, #82371e", "#167c93, #085469", "#415cab, #24396e"]) {
    assert.ok(homeCss.includes(`linear-gradient(145deg, ${gradient})`), `shortcut gradient ${gradient} is present`);
  }
  assert.doesNotMatch(homeCss, /\.home-shortcuts a:nth-child\(6\) \{ background: #fff/, "tiles are not flattened back to white");
  assert.ok(homeCss.lastIndexOf(".home-shortcuts a:hover { color: white;") > homeCss.lastIndexOf(".home-shortcuts a:hover { color: #294b91"), "the white-on-colour hover wins");
});
