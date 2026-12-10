import "./fonts.css";
import "./fonts-editorial.css";
import "@epelawa/ui/tokens.css";
import "@epelawa/ui/ui.css";
import "@epelawa/ui/forms.css";
import "./globals.css";
import "./native-controls.css";

// The layout reads nothing from the request (no headers, cookies or session),
// so public pages can be served from the CDN cache and refreshed on publish.
// The visitor's language and sign-in state are applied in the browser.
export const viewport: Viewport = { themeColor: "#F1F4FA" };
// Default for every page below: rebuilt at most once an hour, and straight away when staff
// publish or change content (lib/public-refresh.ts). Pages that change faster set less.
export const revalidate = 3600;

import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import Connectivity from "./connectivity";
import SiteHeader from "../components/site-header";
import FloatingSupport from "../components/floating-support";
import NewsFooter from "../components/news-footer";
import SiteFooter from "../components/site-footer";
import { mainNavigation } from "../lib/navigation";
import { isIndexingAllowed, siteUrl, verificationTags } from "../lib/site";
import { themeScript } from "../lib/theme";
import ScrollToTop from "../components/scroll-to-top";
import BackToTop from "../components/back-to-top";
import AuthCallbackErrorRouter from "../components/auth-callback-error-router";
import MemberMobileNav from "../components/member-mobile-nav";
import YorubaTranslator from "../components/yoruba-translator";
import { NotificationSoundListener } from "../components/notification-sound";
import ToastRegion from "../components/toast";
import SlashFocus from "../components/slash-focus";
import PushOnboarding from "../components/push-onboarding";
import VisitPing from "../components/visit-ping";
import RadioMiniPlayer from "../components/radio-mini-player";
import LiveNewsBar from "../components/live-news-bar";
import OpenInAppBanner from "../components/open-in-app";

const description =
  "News, community history, local discussion, maps, local business, tourism, radio and Who is Who for Epe Division.";

/** Owner request: cover the common ways people type the brand and the area in Search. */
const keywords = [
  "EPE LAWA", "Epe LAWA", "Epe Lawa", "epe lawa", "EPELAWA", "EpeLawa", "epelawa.com",
  "EPE LAWA news", "Epe Lawa news", "EPE LAWA Nigeria", "EPE LAWA Lagos", "EPE LAWA Epe Division",
  "Epe Lawa online", "Epe Lawa latest", "EPE LAWA today", "Epe Lawa live", "EPE LAWA media",
  "Epe news", "Epe news today", "Epe latest news", "Epe breaking news", "Epe Lagos news",
  "Epe Nigeria news", "Epe Division news", "news in Epe Division", "Epe Lagos newspaper",
  "Epe Lagos State", "Epe town", "Epe community", "Epe LGA", "Epe Local Government",
  "Ijebu Epe news", "Epe Ogun news", "Lawa", "Lawa Epe", "Lawa news",
  "Epe radio", "Epe radio online", "listen to Epe radio", "Epe community radio",
  "Epe business directory", "businesses in Epe", "Epe market", "Epe tourism", "visit Epe",
  "Epe tourist attractions", "Epe history", "Epe community history", "Itan ilu Epe",
  "Ìtàn Ilú Mi", "Who is Who Epe", "Epe people", "Epe community chat", "Epe events", "Epe map",
  "directions to Epe", "Epe jobs", "careers in Epe", "Epe broadcasters",
];

const verification = verificationTags();

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: "EPE LAWA — The Voice of Epe Division", template: "%s | EPE LAWA" },
  description,
  keywords,
  robots: isIndexingAllowed() ? undefined : { index: false, follow: false },
  ...(verification.present ? { verification: verification.tags } : {}),
  // Only the feed link is site-wide. Canonical/hreflang belong to each page: inherited
  // here they pointed every page without its own metadata at the homepage.
  alternates: { types: { "application/rss+xml": "/feed.xml" } },
  openGraph: {
    type: "website",
    siteName: "EPE LAWA",
    title: "EPE LAWA — The Voice of Epe Division",
    description,
    url: "/",
    images: [{ url: "/share.png", width: 1200, height: 630, alt: "EPE LAWA — The Voice of Epe Division" }],
  },
  twitter: { card: "summary_large_image", title: "EPE LAWA — The Voice of Epe Division", description, images: ["/share.png"] },
  icons: { icon: [{ url: "/favicon.ico", sizes: "48x48", type: "image/x-icon" }, { url: "/icon.png", sizes: "192x192", type: "image/png" }], apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }] },
};

const navigation = mainNavigation();


function publicOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  try { return new URL(raw).origin; } catch { return null; }
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" data-theme="light" data-scroll-behavior="smooth" style={{ colorScheme: "light" }} suppressHydrationWarning>
      <head>
        {/* The headline face paints the first headline on every page; start it with the document. */}
        <link rel="preload" href="/fonts/newsreader-latin-wght-normal.62981321.woff2" as="font" type="font/woff2" crossOrigin="" />
      </head>
      <body>
        {/* Supabase is only called from the browser after the first view (sign-in state, live counts),
            so a DNS lookup is enough; a full preconnect sat unused (PageSpeed "unused preconnect"). */}
        {publicOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL) ? (
          <link rel="dns-prefetch" href={publicOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL) as string} />
        ) : null}
        {/* R2 serves plain <img> files (no CORS), so the preconnect must not be crossOrigin or it is never reused. */}
        {publicOrigin(process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL) ? (
          <link rel="preconnect" href={publicOrigin(process.env.NEXT_PUBLIC_R2_PUBLIC_BASE_URL) as string} />
        ) : null}
        {/* Allowed by its hash on private pages and by the public-page rule elsewhere (lib/csp.ts). */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <NotificationSoundListener />
        <ScrollToTop />
        <ToastRegion />
        <AuthCallbackErrorRouter />
        <SlashFocus />
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <SiteHeader items={navigation} />
        <LiveNewsBar />
        <main id="main" className="site-main" tabIndex={-1}>
          {children}
        </main>
        <SiteFooter><Suspense fallback={null}><NewsFooter listing /></Suspense></SiteFooter>
        <Suspense fallback={null}><MemberMobileNav /></Suspense>
        <BackToTop />
        <Connectivity />
        <VisitPing />
        <FloatingSupport enabled={process.env.ENQUIRY_INTAKE_ENABLED === "true"} />
        <PushOnboarding smokeTest={process.env.BROWSER_SMOKE_TEST === "true"} />
        <RadioMiniPlayer />
        <OpenInAppBanner />
        <YorubaTranslator />

      </body>
    </html>
  );
}
