import { Suspense } from "react";
import { unstable_noStore as noStore } from "next/cache";
import type { Metadata } from "next";
import Link from "../components/site-link";
import { ArrowRightIcon, ArrowUpRightIcon, UsersIcon, ListenShortcutIcon, HistoryBookIcon, StallIcon, MessageCircleIcon, CalendarShortcutIcon, RoadIcon, MapPinIcon, CheckIcon } from "../components/icons";
import { formatPublishedDate } from "../lib/dates";
import { getLatestStories, getHomeBreakingStories, getHomeBusinesses, getHomePlaces, getHomeEvents, getHomeStores, type HomeStore, type LatestStory, type HomeBreakingStory, type PublicListResult, type HomeBusiness, type HomePlace, type HomeEvent } from "../lib/home-data";
import { getManagedContent, ManagedAnnouncementBanner, ManagedContentCard, type ManagedContentListResult } from "../modules/managed-content";
import "./home.css";
import CookieBanner from "../components/cookie-banner";
import HeroCarousel from "../components/hero-carousel";
import HeroSearch from "../components/hero-search";
import NewsImage from "../components/news-image";
import ArticleByline from "../components/article-byline";
import StoryStats from "../components/story-stats";
import { HomeBreakingTicker } from "../components/home-breaking-ticker";
import { BreakingBadge } from "../components/breaking-news";
import { HomeSectionReveal } from "../components/home-sections";
import SitePoll from "../components/site-poll";
import HomeLivePill from "../components/home-live-pill";
import EpePhoto from "../components/epe-photo";
import { t, type SiteLanguage } from "../lib/i18n";
import StructuredData from "../components/structured-data";
import SponsorSlot, { AdvertiseCallout } from "../components/sponsor-slot";
import { organizationSchema, websiteSchema } from "../lib/structured-data";
import { businessHref } from "../lib/business-directory";
import BusinessLogo from "../components/business/business-logo";
import { OpenNowMark } from "../components/business/open-now-filter";
import { logoDisplayUrl, publicMediaUrl } from "../lib/media";
import { nairaText } from "../lib/stores";
import { PLAY_STORE_URL } from "../lib/app-store";

export const metadata: Metadata = {
  alternates: { canonical: "/", types: { "application/rss+xml": "/feed.xml" }, languages: { en: "/", "x-default": "/" } },
};

// The homepage is cached on the CDN, so it renders in English; a Yorùbá choice is applied in the
// browser by <YorubaTranslator>.
const HOME_LANGUAGE: SiteLanguage = "en";

// Backstop timer for the cached homepage. Staff changes rebuild it at once (news, breaking,
// businesses, events, Ads desk, radio and live all call refreshPublic, which includes "/"),
// and breaking headlines expire in the browser (HomeBreakingTicker), so the timer only
// covers what has no server-side hook: new stores made in the app, poll vote totals and
// the "upcoming events" window. Five minutes instead of one cuts the worst-case rebuilds
// from 1,440 to 288 a day (docs/performance/PERFORMANCE_AUDIT.md, homepage freshness).
export const revalidate = 300;

/** Lead story + up to four in the rail + a row of more. */
const FRONT_PAGE_STORIES = 8;

export default function Home() {
  // The isolated browser harness exercises Suspense under a deliberately slow
  // synthetic read. Real public requests retain the ISR contract above.
  if (process.env.EPE_PUBLIC_SMOKE === "1" && process.env.NEXT_PUBLIC_SUPABASE_URL === "https://localhost:54322") noStore();
  const renderedAt = Date.now();
  // Start every read together; none of them blocks the static hero and discovery content.
  const storiesPromise = getLatestStories(FRONT_PAGE_STORIES);
  const breakingPromise = getHomeBreakingStories(renderedAt);
  const businessesPromise = getHomeBusinesses(7);
  const storesPromise = getHomeStores(4);
  const placesPromise = getHomePlaces(4);
  const eventsPromise = getHomeEvents(renderedAt, 3);
  const announcementsPromise = getManagedContent("announcement", { limit: 1 });
  const featuredPromise = getManagedContent(undefined, { featured: true, limit: 3 });
  const lang = HOME_LANGUAGE;

  return (
    <div className="public-home">
      <StructuredData data={[websiteSchema(), organizationSchema()]} />
      <section className="home-hero" aria-labelledby="home-title">
        <HeroCarousel>
          <div className="home-hero__content">
            <p className="home-hero__kicker">EPE LAWA · Epe Division, Lagos State</p>
            <h1 id="home-title">{t(lang, "home.title.line1")}<br /><span className="home-hero__accent">{t(lang, "home.title.line2")}</span></h1>
            <p className="home-hero__lede">{t(lang, "home.lede")}</p>
            <div className="home-hero__actions">
              <Link href="/news" className="btn-primary">{t(lang, "home.cta.news")} <ArrowRightIcon size={17} aria-hidden="true" /></Link>
              <Link href="/radio" className="home-hero__listen"><ListenShortcutIcon size={18} aria-hidden="true" /> Listen live</Link>
            </div>
            <HeroSearch />
          </div>
        </HeroCarousel>
      </section>

      <div className="ep-container home-discovery">
        <div className="home-section-head">
          <h2 id="explore-title">Explore EPE LAWA</h2>
          <p>Everything the community has built, in one place.</p>
        </div>
        {/* Shortcuts come first in the DOM as well as visually, so reading and tab order match what is seen. */}
        <nav className="home-shortcuts" aria-label="Explore EPE LAWA">
          {[
            { href: "/itan-ilu-mi", label: t(lang, "home.shortcut.history"), Icon: HistoryBookIcon },
            { href: "/tourism", label: t(lang, "home.shortcut.places"), Icon: MapPinIcon },
            { href: "/map", label: t(lang, "home.shortcut.map"), Icon: RoadIcon },
            { href: "/business-directory", label: t(lang, "home.shortcut.business"), Icon: StallIcon },
            { href: "/events", label: t(lang, "home.shortcut.events"), Icon: CalendarShortcutIcon },
            { href: "/forum", label: t(lang, "home.shortcut.forum"), Icon: MessageCircleIcon },
          ].map(({ href, label, Icon }) => <Link href={href} key={href}><span aria-hidden="true"><Icon size={26} /></span><span>{label}</span></Link>)}
        </nav>
      </div>

      <Suspense fallback={null}><HomeAnnouncements announcementsPromise={announcementsPromise} /></Suspense>
      <Suspense fallback={null}><HomeFeatured featuredPromise={featuredPromise} /></Suspense>

      <Suspense fallback={null}><HomeBreaking storiesPromise={breakingPromise} renderedAt={renderedAt} /></Suspense>

      <Suspense fallback={<HomeNewsSkeleton />}><HomeNews storiesPromise={storiesPromise} renderedAt={renderedAt} lang={lang} /></Suspense>

      <HomeSectionReveal><div className="ep-container">
        <section className="home-radio" aria-labelledby="home-radio-title">
          <span className="home-radio__icon" aria-hidden="true"><ListenShortcutIcon size={30} /></span>
          <div className="home-radio__copy">
            <p className="home-kicker home-kicker--light">Listen now</p>
            <h2 id="home-radio-title">Live radio</h2>
            <p>{t(lang, "home.radio.subtitle")}</p>
            <ul className="home-radio__stations" aria-label="Stations on EPE LAWA Radio">
              <li><strong>Radio Lagos</strong> 107.5 FM</li>
              <li><strong>Guts FM</strong> 104.9 FM</li>
            </ul>
          </div>
          <Link href="/radio" className="home-radio__action">{t(lang, "home.radio.cta")} <ArrowRightIcon size={17} aria-hidden="true" /></Link>
        </section>
      </div></HomeSectionReveal>

      <HomeSectionReveal><section className="home-itan" aria-labelledby="home-itan-title">
        <div className="ep-container home-itan__inner">
          <EpePhoto slug="07-epe-boy-building-a-canoe-jpg" sizes="(min-width: 961px) 560px, 100vw" className="home-itan__photo" />
          <div className="home-itan__copy">
            <p className="home-kicker">Ìtàn Ilú Mi · My Community History</p>
            <h2 id="home-itan-title">The stories of our towns, kept by the people who know them.</h2>
            <p>Histories, photographs and memories from across Epe Division, reviewed before they are published and credited to the people who share them.</p>
            <div className="home-itan__actions">
              <Link className="btn-primary" href="/itan-ilu-mi">Read Ìtàn Ilú Mi <ArrowRightIcon size={16} aria-hidden="true" /></Link>
              <Link className="ui-text-link" href="/itan-ilu-mi#contribute">{t(lang, "home.community.shareHistory")} <ArrowRightIcon size={15} aria-hidden="true" /></Link>
            </div>
          </div>
        </div>
      </section></HomeSectionReveal>

      <HomeSectionReveal><Suspense fallback={null}><HomeBusinesses businessesPromise={businessesPromise} /></Suspense></HomeSectionReveal>

      <HomeSectionReveal><Suspense fallback={null}><HomeStores storesPromise={storesPromise} /></Suspense></HomeSectionReveal>

      <HomeMapAi />

      <div className="home-sponsor"><Suspense fallback={<AdvertiseCallout />}><SponsorSlot /></Suspense></div>

      <HomeSectionReveal><Suspense fallback={null}><HomeOutAndAbout placesPromise={placesPromise} eventsPromise={eventsPromise} /></Suspense></HomeSectionReveal>

      <HomeSectionReveal><section className="ep-container home-community connection-panel" aria-labelledby="community-title">
        <div className="home-community__copy">
          <p className="home-kicker">Community</p>
          <h2 id="community-title">{t(lang, "home.community.title1")}</h2>
          <p>{t(lang, "home.community.body")}</p>
          <ul className="home-community__contribute" aria-label={t(lang, "home.community.contributeLabel")}>
            <li><Link href="/itan-ilu-mi#contribute">{t(lang, "home.community.shareHistory")} <ArrowRightIcon size={15} aria-hidden="true" /></Link></li>
            <li><Link href="/business-directory/submit">{t(lang, "home.community.listBusiness")} <ArrowRightIcon size={15} aria-hidden="true" /></Link></li>
            <li><Link href="/events">Add an event <ArrowRightIcon size={15} aria-hidden="true" /></Link></li>
          </ul>
        </div>
        <div className="home-community__actions">
          <span className="connection-panel__icon" aria-hidden="true"><UsersIcon size={40} /></span>
          <Link className="btn-primary" href="/auth">{t(lang, "home.community.cta")} <ArrowUpRightIcon size={16} aria-hidden="true" /></Link>
          <Link className="ui-text-link" href="/guidelines">{t(lang, "home.community.guidelines")}</Link>
        </div>
      </section></HomeSectionReveal>
      {/* SitePoll renders its own .home-poll wrapper only when an active poll exists, so no empty band is left above the footer. */}
      <Suspense fallback={null}><SitePoll /></Suspense>

      <section className="home-app" aria-labelledby="home-app-title">
        <div className="ep-container home-app__inner">
          <div className="home-app__copy">
            <p className="home-kicker home-kicker--light">The EPE LAWA app</p>
            <h2 id="home-app-title">Epe Division in your pocket.</h2>
            <ul className="home-app__features">
              {["Chats and community groups, encrypted", "Live radio that keeps playing in the background", "Breaking-news alerts you choose", "The map, businesses and events, offline-friendly"].map((item) => <li key={item}><CheckIcon size={16} aria-hidden="true" /> {item}</li>)}
            </ul>
            <div className="home-app__actions">
              <a className="home-app__store" href={PLAY_STORE_URL} rel="noopener"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4.6 2.3c-.3.3-.5.8-.5 1.4v16.6c0 .6.2 1.1.5 1.4l9.2-9.7-9.2-9.7Zm10.6 8.3 2.7-2.8L6.6 1.4l8.6 9.2Zm0 2.8-8.6 9.2 11.3-6.4-2.7-2.8Zm5.6-3.2-2.4-1.4-3 3.2 3 3.2 2.4-1.4c.9-.5.9-1.9 0-3.6Z" /></svg><span><small>Get it on</small> Google Play</span></a>
              <Link className="ui-text-link home-app__more" href="/get-the-app">iPhone and more <ArrowRightIcon size={15} aria-hidden="true" /></Link>
            </div>
          </div>
          <EpePhoto slug="43-epe-water-transportation-in-epe-town" sizes="(min-width: 961px) 480px, 100vw" className="home-app__photo" />
        </div>
      </section>

      <section className="ep-container home-trust" aria-labelledby="home-trust-title">
        <h2 id="home-trust-title" className="home-trust__title">Made in Epe, for Epe.</h2>
        <p>EPE LAWA brings together local news, community history, the Village Square, maps, businesses, tourism, radio and Who is Who for Epe Division. Listings and stories appear when they are approved; we correct mistakes openly.</p>
        <ul className="home-trust__links">
          <li><Link href="/about">About EPE LAWA</Link></li>
          <li><Link href="/editorial-policy">Editorial policy</Link></li>
          <li><Link href="/corrections">Corrections</Link></li>
          <li><Link href="/contact">Contact the newsroom</Link></li>
          <li><Link href="/advertise">Advertise</Link></li>
        </ul>
      </section>
      <CookieBanner />
    </div>
  );
}

async function HomeAnnouncements({ announcementsPromise }: { announcementsPromise: Promise<ManagedContentListResult> }) {
  const result = await announcementsPromise;
  return result.state === "ok" && result.items.length > 0 ? <ManagedAnnouncementBanner items={result.items} /> : null;
}

async function HomeFeatured({ featuredPromise }: { featuredPromise: Promise<ManagedContentListResult> }) {
  const result = await featuredPromise;
  if (result.state !== "ok" || result.items.length === 0) return null;
  return (
    <section className="ep-container ui-stack" aria-labelledby="featured-title">
      <div className="home-section-head"><h2 id="featured-title">Featured from EPE LAWA</h2></div>
      <div className="ui-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
        {result.items.map((row) => <ManagedContentCard key={row.id} row={row} />)}
      </div>
    </section>
  );
}

async function HomeBreaking({ storiesPromise, renderedAt }: { storiesPromise: Promise<PublicListResult<HomeBreakingStory>>; renderedAt: number }) {
  const breaking = await storiesPromise;
  return breaking.state === "ok" ? <HomeBreakingTicker stories={breaking.items} initialTime={renderedAt} /> : null;
}

function HomeNewsSkeleton() {
  return <section className="ep-container home-news" aria-label="Top stories" aria-busy="true" role="status">
    <div className="home-section-head"><h2>Top stories</h2></div>
    <span className="sr-only">Loading latest news</span>
    <div className="home-news-skeleton" aria-hidden="true">
      <div className="home-news-skeleton__lead"><div className="home-news-skeleton__image" /><div className="home-news-skeleton__copy"><span /><span /><span /></div></div>
      <div className="home-news-skeleton__rail">{[0, 1, 2].map((item) => <div className="home-news-skeleton__row" key={item}><div className="home-news-skeleton__thumb" /><div className="home-news-skeleton__copy"><span /><span /></div></div>)}</div>
    </div>
  </section>;
}

function StoryMeta({ story, renderedAt }: { story: LatestStory; renderedAt: number }) {
  return <span className="home-story-meta">
    <span className="home-story-kicker">{story.category ?? "Epe Division"}</span>
    {story.breakingUntil ? <BreakingBadge until={story.breakingUntil} initialTime={renderedAt} /> : null}
    {story.publishedAt ? <><span aria-hidden="true">·</span><time dateTime={story.publishedAt}>{formatPublishedDate(story.publishedAt)}</time></> : null}
  </span>;
}

async function HomeNews({ storiesPromise, renderedAt, lang }: { storiesPromise: Promise<PublicListResult<LatestStory>>; renderedAt: number; lang: SiteLanguage }) {
  const stories = await storiesPromise;
  const [lead, ...others] = stories.items;
  const rail = others.slice(0, 4);
  const more = others.slice(4, 7);
  return (
      <section className="ep-container home-news" aria-labelledby="latest-title">
        <div className="home-section-head home-news__heading">
          <div><h2 id="latest-title">Top stories</h2><HomeLivePill since={renderedAt} label="story" /></div>
          <Link className="ui-text-link" href="/news">{t(lang, "home.news.viewAll")} <ArrowRightIcon size={17} aria-hidden="true" /></Link>
        </div>
        {stories.state === "ok" && lead ? (
          <div className={`home-front${rail.length ? "" : " home-front--solo"}`}>
            <ul className={`home-story-list home-story-list--${Math.min(1 + rail.length, 3)}`}>
              {[lead, ...rail].map((story, index) => {
                const storyHref = `/news/${story.slug}`;
                return (
                  <li key={story.slug} className={index === 0 ? "home-story-item home-story-item--lead" : "home-story-item home-story-item--support"}>
                    <article className="home-story-card">
                      <figure className="home-story-cover">
                        <Link className="home-story-cover-link" href={storyHref} aria-label={`Read story: ${story.title}`} tabIndex={-1}>
                          <NewsImage className="home-story-image" src={story.cover?.src} alt={story.cover?.alt ?? "EPE LAWA logo"} loading={index === 0 ? "eager" : "lazy"} />
                        </Link>
                      </figure>
                      <div className="home-story-copy">
                        <StoryMeta story={story} renderedAt={renderedAt} />
                        {index === 0 ? <h3 className="home-story-headline"><Link href={storyHref}>{story.title}</Link></h3> : <h3><Link href={storyHref}>{story.title}</Link></h3>}
                        {story.summary && index === 0 ? <p className="home-story-summary">{story.summary}</p> : null}
                        {index === 0 ? <>
                          <div className="home-story-foot">
                            <p className="home-story-byline">{story.authorName ? <ArticleByline name={story.authorName} /> : t(lang, "home.byline.unavailable")}</p>
                            {story.engagement ? <StoryStats className="home-story-engagement" stats={story.engagement} labels={{ read: t(lang, "home.engagement.read"), views: t(lang, "home.engagement.views"), comments: t(lang, "home.engagement.comments") }} /> : null}
                          </div>
                          <Link className="home-story-read" href={storyHref} aria-label={`${t(lang, "home.story.read")}: ${story.title}`}>{t(lang, "home.story.read")} <ArrowUpRightIcon size={16} aria-hidden="true" /></Link>
                        </> : null}
                      </div>
                    </article>
                  </li>
                );
              })}
              {rail.length > 0 && rail.length < 3 ? (
                <li className="home-story-item home-story-item--support home-story-item--extras">
                  <Link className="home-front__card home-front__card--radio" href="/radio">
                    <span className="home-kicker home-kicker--light">Listen now</span>
                    <strong>EPE LAWA Radio</strong>
                    <span>Radio Lagos and Guts FM, live in your browser.</span>
                    <span className="home-front__go">Open the player <ArrowRightIcon size={15} aria-hidden="true" /></span>
                  </Link>
                  <Link className="home-front__card" href="/itan-ilu-mi">
                    <span className="home-kicker">Ìtàn Ilú Mi</span>
                    <strong>Community history</strong>
                    <span>Memories, records and photographs from the towns of Epe Division.</span>
                    <span className="home-front__go">Read the histories <ArrowRightIcon size={15} aria-hidden="true" /></span>
                  </Link>
                </li>
              ) : null}
            </ul>
            {rail.length === 0 ? (
              <aside className="home-front__aside" aria-label="While you are here">
                <Link className="home-front__card home-front__card--radio" href="/radio">
                  <span className="home-kicker home-kicker--light">Listen now</span>
                  <strong>EPE LAWA Radio</strong>
                  <span>Radio Lagos and Guts FM, live in your browser.</span>
                  <span className="home-front__go">Open the player <ArrowRightIcon size={15} aria-hidden="true" /></span>
                </Link>
                <Link className="home-front__card" href="/itan-ilu-mi">
                  <span className="home-kicker">Ìtàn Ilú Mi</span>
                  <strong>Community history</strong>
                  <span>Memories, records and photographs from the towns of Epe Division.</span>
                  <span className="home-front__go">Read the histories <ArrowRightIcon size={15} aria-hidden="true" /></span>
                </Link>
                <Link className="home-front__card" href="/news">
                  <span className="home-kicker">Newsroom</span>
                  <strong>All the latest reporting</strong>
                  <span>Every published story, newest first, with search and categories.</span>
                  <span className="home-front__go">{t(lang, "home.news.viewAll")} <ArrowRightIcon size={15} aria-hidden="true" /></span>
                </Link>
              </aside>
            ) : null}
            {more.length > 0 ? (
              <ul className="home-more-list" aria-label="More news">
                {more.map((story) => <li key={story.slug}><StoryMeta story={story} renderedAt={renderedAt} /><Link href={`/news/${story.slug}`}>{story.title}</Link></li>)}
              </ul>
            ) : null}
          </div>
        ) : (
          <div className={`home-story-state${stories.state === "error" ? " home-story-state--error" : ""}`} role={stories.state === "error" ? "status" : undefined}>
            <h3>{stories.state === "ok" ? t(lang, "home.empty.title") : "The newsroom is unavailable right now"}</h3>
            <p>{stories.state === "ok" ? t(lang, "home.empty.body") : "No stories are shown while the published newsroom cannot be reached."}</p>
            <Link href="/news" className="ui-text-link">{t(lang, "home.empty.cta")} <ArrowRightIcon size={16} aria-hidden="true" /></Link>
          </div>
        )}
      </section>
  );
}

async function HomeBusinesses({ businessesPromise }: { businessesPromise: Promise<HomeBusiness[]> }) {
  const businesses = await businessesPromise;
  return (
    <section className="ep-container home-band" aria-labelledby="home-business-title">
      <div className="home-section-head">
        <div><p className="home-kicker">Business directory</p><h2 id="home-business-title">Local businesses</h2></div>
        <Link className="ui-text-link" href="/business-directory">Browse the directory <ArrowRightIcon size={16} aria-hidden="true" /></Link>
      </div>
      <ul className="home-business-list">
        {businesses.map((business) => (
          <li key={business.slug}>
            <Link className="home-business" href={businessHref(business.slug)}>
              <BusinessLogo src={logoDisplayUrl(business.logoKey)} name={business.name} size="sm" />
              <span className="home-business__copy">
                <strong>{business.name}</strong>
                <span>{[business.category, business.area].filter(Boolean).join(" · ") || "Local business"}</span>
                {business.verified || business.hours ? <span className="home-business__tags">
                  {business.verified ? <span className="home-business__verified"><CheckIcon size={13} aria-hidden="true" /> Verified</span> : null}
                  {business.hours ? <OpenNowMark hours={business.hours} /> : null}
                </span> : null}
              </span>
            </Link>
          </li>
        ))}
        <li>
          <Link className="home-business home-business--add" href="/business-directory/submit">
            <span className="home-business__mark" aria-hidden="true">+</span>
            <span className="home-business__copy"><strong>List your business</strong><span>Free for businesses in Epe Division.</span></span>
          </Link>
        </li>
      </ul>
    </section>
  );
}

/** Shop local: the newest open stores. Hidden entirely until at least one store is open. */
async function HomeStores({ storesPromise }: { storesPromise: Promise<HomeStore[]> }) {
  const stores = await storesPromise;
  if (!stores.length) return null;
  return (
    <section className="ep-container home-band" aria-labelledby="home-stores-title">
      <div className="home-section-head">
        <div><p className="home-kicker">Stores</p><h2 id="home-stores-title">Shop local</h2></div>
        <Link className="ui-text-link" href="/stores">All stores <ArrowRightIcon size={16} aria-hidden="true" /></Link>
      </div>
      <ul className="home-store-list">
        {stores.map((store) => {
          const cover = publicMediaUrl(store.coverKey);
          const logo = cover ? null : logoDisplayUrl(store.logoKey);
          const image = cover ?? logo;
          return (
            <li key={store.slug}>
              <Link className="home-store" href={`/stores/${encodeURIComponent(store.slug)}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {image ? <img className={logo ? "home-store__image home-store__image--logo" : "home-store__image"} src={image} alt="" loading="lazy" width={320} height={200} /> : <span className="home-store__image home-store__image--empty" aria-hidden="true">{store.name.slice(0, 1).toUpperCase()}</span>}
                <span className="home-store__copy">
                  <strong>{store.name}</strong>
                  <span>{[store.area, `${store.products} product${store.products === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</span>
                  {store.fromKobo !== null ? <span className="home-store__price">From {nairaText(store.fromKobo)}</span> : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Same quick questions as the app's Map AI; each opens /map and asks straight away. */
const MAP_AI_QUICK = [
  { label: "Hospital", question: "Where is the nearest hospital to me?" },
  { label: "Pharmacy", question: "Find the nearest pharmacy" },
  { label: "Fuel", question: "Where is the nearest filling station?" },
  { label: "Bank & ATM", question: "Where is the nearest bank or ATM?" },
  { label: "Market", question: "Which market is closest to me?" },
  { label: "Motor park", question: "Where is the nearest motor park or bus stop?" },
];
const MAP_AI_ASK = ["How do I get to Epe General Hospital?", "How much is a keke from Epe garage to Lagos Road?", "Where can I eat fresh fish in Epe?"];
const askHref = (question: string) => `/map?ask=${encodeURIComponent(question)}`;

function HomeMapAi() {
  return (
    <HomeSectionReveal><div className="ep-container">
      <section className="home-mapai" aria-labelledby="home-mapai-title">
        <div className="home-mapai__copy">
          <p className="home-kicker home-kicker--light">Map AI</p>
          <h2 id="home-mapai-title">Where do you want to go?</h2>
          <p>Routes, fares, opening hours and places anywhere in Epe Division, shown on the map. English, Yorùbá and Pidgin all work.</p>
          <ul className="home-mapai__quick" aria-label="Find the nearest">
            {MAP_AI_QUICK.map((item) => <li key={item.label}><Link href={askHref(item.question)}>{item.label}</Link></li>)}
          </ul>
        </div>
        <ul className="home-mapai__asks" aria-label="Try asking">
          {MAP_AI_ASK.map((question) => <li key={question}><Link href={askHref(question)}><RoadIcon size={18} aria-hidden="true" /><span>{question}</span><ArrowUpRightIcon size={16} aria-hidden="true" /></Link></li>)}
          <li><Link className="home-mapai__open" href="/map">Open Map AI <ArrowRightIcon size={16} aria-hidden="true" /></Link></li>
        </ul>
      </section>
    </div></HomeSectionReveal>
  );
}

const EVENT_DAY = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", day: "numeric" });
const EVENT_MONTH = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", month: "short" });
const EVENT_TIME = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", weekday: "short", hour: "numeric", minute: "2-digit", hour12: true });

async function HomeOutAndAbout({ placesPromise, eventsPromise }: { placesPromise: Promise<HomePlace[]>; eventsPromise: Promise<HomeEvent[]> }) {
  const [places, events] = await Promise.all([placesPromise, eventsPromise]);
  return (
    <section className="ep-container home-band home-outabout" aria-label="Places and events">
      <div className="home-places">
        <div className="home-section-head">
          <div><p className="home-kicker">Tourism</p><h2 id="home-places-title">Places to visit</h2></div>
          <Link className="ui-text-link" href="/tourism">All places <ArrowRightIcon size={16} aria-hidden="true" /></Link>
        </div>
        {places.length ? (
          <ul className="home-place-list" aria-labelledby="home-places-title">
            {places.map((place) => (
              <li key={place.slug}>
                <Link className="home-place" href={`/tourism/${encodeURIComponent(place.slug)}`}>
                  <span className="home-place__pin" aria-hidden="true"><MapPinIcon size={18} /></span>
                  <span className="home-place__copy"><strong>{place.name}</strong>{place.summary ? <span>{place.summary}</span> : null}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="home-empty-card">
            <span className="home-empty-card__icon" aria-hidden="true"><MapPinIcon size={20} /></span>
            <p><strong>No places listed yet.</strong> Know a beach, shrine, market or lagoon view visitors should see?</p>
            <Link className="ui-text-link" href="/tourism#contribute-title">Suggest a place <ArrowRightIcon size={15} aria-hidden="true" /></Link>
          </div>
        )}
      </div>
      <div className="home-events">
        <div className="home-section-head">
          <div><p className="home-kicker">What&rsquo;s on</p><h2 id="home-events-title">Upcoming events</h2></div>
          <Link className="ui-text-link" href="/events">Calendar <ArrowRightIcon size={16} aria-hidden="true" /></Link>
        </div>
        {events.length ? (
          <ul className="home-event-list" aria-labelledby="home-events-title">
            {events.map((event) => (
              <li key={event.slug}>
                <Link className="home-event" href={`/events#event-${encodeURIComponent(event.slug)}`}>
                  <time className="home-event__date" dateTime={event.startsAt}><span>{EVENT_MONTH.format(new Date(event.startsAt))}</span><strong>{EVENT_DAY.format(new Date(event.startsAt))}</strong></time>
                  <span className="home-event__copy"><strong>{event.title}</strong><span>{[EVENT_TIME.format(new Date(event.startsAt)), event.venue].filter(Boolean).join(" · ")}</span></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="home-empty-card">
            <span className="home-empty-card__icon" aria-hidden="true"><CalendarShortcutIcon size={22} /></span>
            <p><strong>Nothing on the calendar yet.</strong> Planning a community event, service or celebration in Epe Division?</p>
            <Link className="ui-text-link" href="/events">Add your event <ArrowRightIcon size={15} aria-hidden="true" /></Link>
          </div>
        )}
      </div>
    </section>
  );
}
