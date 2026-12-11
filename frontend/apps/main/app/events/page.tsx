import type { Metadata } from "next";
import StructuredData from "../../components/structured-data";
import { eventSchema } from "../../lib/structured-data";
import Link from "../../components/site-link";
import { publicDb } from "../../lib/supabase-public";
import { EmptyPanel, PageFrame } from "../../components/design-system";
import SubmitEventModal from "./submit-modal";
import AddToCalendar from "./add-to-calendar";
import { EVENT_CATEGORIES, eventCategoryLabel } from "./event-categories";
import EventFilter from "./event-filter";
import ShareEvent from "./share-event";
import { googleCalendarUrl } from "../../lib/event-calendar";
import { publicMediaUrl } from "../../lib/media";
import { siteUrl } from "../../lib/site";
import styles from "./events.module.css";

export const metadata: Metadata = {
  title: "Events",
  description: "Festivals, meetings, markets and gatherings across Epe Division — reviewed by the EPE LAWA desk.",
  alternates: { canonical: "/events" },
};

type EventRow = {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  venue: string | null;
  category: string | null;
  starts_at: string;
  ends_at: string | null;
  image_key: string | null;
  image_alt: string | null;
};

// Served from the CDN cache; refreshed when an event is published or changed
// (lib/public-refresh.ts) and every 5 minutes so past events drop off.
export const revalidate = 300;

const PAGE_SIZE = 50;
const DAY_MS = 86_400_000;
const LAGOS = "Africa/Lagos";

const dayKey = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: LAGOS, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms));
const fmt = (value: string, options: Intl.DateTimeFormatOptions) => new Date(value).toLocaleString("en-NG", { ...options, timeZone: LAGOS });
const timeOf = (value: string) => fmt(value, { hour: "numeric", minute: "2-digit", hour12: true });

/** "Saturday 6 December · 10:00 am – 1:00 pm", collapsing the end to a time when it is the same day. */
function eventDate(event: { starts_at: string; ends_at: string | null }): string {
  const start = new Date(event.starts_at);
  if (Number.isNaN(start.getTime())) return "Date to be confirmed";
  const day = fmt(event.starts_at, { weekday: "long", day: "numeric", month: "long" });
  if (!event.ends_at || Number.isNaN(new Date(event.ends_at).getTime())) return `${day} · ${timeOf(event.starts_at)}`;
  if (dayKey(start.getTime()) === dayKey(new Date(event.ends_at).getTime())) return `${day} · ${timeOf(event.starts_at)} – ${timeOf(event.ends_at)}`;
  return `${day}, ${timeOf(event.starts_at)} – ${fmt(event.ends_at, { weekday: "short", day: "numeric", month: "short" })}, ${timeOf(event.ends_at)}`;
}

/** Where an event sits relative to now (the page is refreshed every five minutes). */
function eventStatus(event: EventRow, now: number): { label: string; tone: "live" | "soon" | "later" } | null {
  const start = new Date(event.starts_at).getTime();
  const end = event.ends_at ? new Date(event.ends_at).getTime() : start + 3 * 60 * 60 * 1000;
  if (Number.isNaN(start)) return null;
  if (start <= now && now < end) return { label: "Happening now", tone: "live" };
  const days = Math.round((Date.parse(`${dayKey(start)}T00:00:00Z`) - Date.parse(`${dayKey(now)}T00:00:00Z`)) / DAY_MS);
  if (days === 0) return { label: `Today, ${timeOf(event.starts_at)}`, tone: "soon" };
  if (days === 1) return { label: "Tomorrow", tone: "soon" };
  if (days > 1 && days < 7) return { label: `In ${days} days`, tone: "later" };
  return null;
}

/** Group heading for a day: Today, Tomorrow, then the weekday and date. */
function dayHeading(key: string, now: number): string {
  if (key === dayKey(now)) return "Today";
  if (key === dayKey(now + DAY_MS)) return "Tomorrow";
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("en-NG", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

const directionsUrl = (venue: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(/epe|lagos|nigeria/i.test(venue) ? venue : `${venue}, Epe, Lagos, Nigeria`)}`;

export default async function EventsPage() {
  const db = publicDb();
  const now = Date.now();
  // Upcoming events, plus anything still running: a three-day festival stays listed until it ends.
  const eventsResult = await db.from("events").select("id,slug,title,description,venue,category,starts_at,ends_at,image_key,image_alt")
    .eq("status", "published")
    .or(`starts_at.gte.${new Date(now - 12 * 60 * 60 * 1000).toISOString()},ends_at.gte.${new Date(now).toISOString()}`)
    .order("starts_at", { ascending: true })
    .limit(PAGE_SIZE);
  if (eventsResult.error) console.error("events list read failed", { code: eventsResult.error.code });
  const events = (eventsResult.data ?? []) as EventRow[];
  // Running events first under "Today", then each day in order.
  const byDay = new Map<string, EventRow[]>();
  for (const event of events) {
    const start = new Date(event.starts_at).getTime();
    const key = start < now ? dayKey(now) : dayKey(start);
    byDay.set(key, [...(byDay.get(key) ?? []), event]);
  }
  const categoryKey = (event: EventRow) => event.category && event.category.length > 0 ? event.category : "community";
  const counts = new Map<string, number>();
  for (const event of events) counts.set(categoryKey(event), (counts.get(categoryKey(event)) ?? 0) + 1);
  const filterOptions = EVENT_CATEGORIES.filter(([key]) => counts.has(key)).map(([key, label]) => ({ key, label, count: counts.get(key) ?? 0 }));
  const thisWeek = events.filter((event) => new Date(event.starts_at).getTime() < now + 7 * DAY_MS).length;
  const liveNow = events.filter((event) => eventStatus(event, now)?.tone === "live").length;

  return <PageFrame className="ui-stack">
    {events.length ? <StructuredData data={events.slice(0, 20).map((event) => eventSchema({ ...event, image: publicMediaUrl(event.image_key) }))} /> : null}
    <header className={styles.header}>
      <div>
        <p className={styles.kicker}>Community calendar</p>
        <h1>What is happening in Epe.</h1>
        <p className={styles.lede}>Festivals, meetings, markets and gatherings — every entry is reviewed before it is listed. Times are local (WAT).</p>
        {events.length ? <p className={styles.summary} role="status">{liveNow ? <><strong>{liveNow} happening now</strong> · </> : null}{thisWeek === 1 ? "1 event" : `${thisWeek} events`} in the next 7 days · {events.length} upcoming in all</p> : null}
      </div>
      <div className={styles.headerActions}>
        <SubmitEventModal />
        <a className="btn-secondary" href="/api/events/calendar.ics" download="epe-lawa-community-events.ics">Download the calendar (.ics)</a>
        <p className={styles.headerNote}>Opens in Apple Calendar, Outlook and Android calendar apps.</p>
      </div>
    </header>

    {eventsResult.error ? <EmptyPanel
      title="The calendar could not load"
      description="We could not reach the community calendar, so no events are shown rather than a guess."
      actions={<Link href="/events" className="btn-secondary">Reload the calendar</Link>}
    /> : !events.length ? <EmptyPanel
      title="No events listed yet"
      description="When the desk publishes community events, they appear here by date. Know of a festival, town hall, market day or match? Send it in — signing in is optional."
      actions={<><SubmitEventModal variant="secondary" /><Link href="/news" className="btn-secondary">Read the latest news</Link></>}
    /> : <>
      <EventFilter options={filterOptions} targetId="events-timeline" />
      <section id="events-timeline" className={styles.timeline} aria-label="Upcoming events by day">
        {[...byDay].map(([key, rows]) => <section key={key} className={styles.day} aria-labelledby={`events-day-${key}`} data-categories={[...new Set(rows.map(categoryKey))].join(" ")}>
          <h2 id={`events-day-${key}`} className={styles.dayHeading}>{dayHeading(key, now)}<span>{rows.length === 1 ? "1 event" : `${rows.length} events`}</span></h2>
          <ul className={styles.eventList}>{rows.map(event => {
            const image = publicMediaUrl(event.image_key);
            const status = eventStatus(event, now);
            const start = new Date(event.starts_at);
            const description = event.description?.trim() ?? "";
            return <li key={event.id} id={`event-${event.slug}`} className={styles.eventCard} data-category={categoryKey(event)}>
              {image ? <div className={styles.eventImage}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image} alt={event.image_alt ?? ""} loading="lazy" decoding="async" width={640} height={360} />
              </div> : null}
              <div className={styles.dateTile} aria-hidden="true">
                <span>{Number.isNaN(start.getTime()) ? "TBC" : fmt(event.starts_at, { month: "short" })}</span>
                <strong>{Number.isNaN(start.getTime()) ? "–" : fmt(event.starts_at, { day: "numeric" })}</strong>
                <span>{Number.isNaN(start.getTime()) ? "" : fmt(event.starts_at, { weekday: "short" })}</span>
              </div>
              <div className={styles.eventBody}>
                <div className={styles.eventTags}>
                  <span className={styles.categoryTag}>{eventCategoryLabel(event.category)}</span>
                  {status ? <span className={styles.statusTag} data-tone={status.tone}>{status.label}</span> : null}
                </div>
                <h3 className={styles.eventTitle}>{event.title}</h3>
                <p className={styles.eventWhen}><time dateTime={event.starts_at}>{eventDate(event)}</time></p>
                {event.venue ? <p className={styles.venue}>
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></svg>
                  <span>{event.venue}</span>
                </p> : null}
                {description ? description.length > 220 ? <details className={styles.more}>
                  <summary><span className={styles.eventDescription}>{description}</span><span className={styles.moreToggle}>Read more</span></summary>
                  <p className={styles.fullDescription}>{description}</p>
                </details> : <p className={"ui-prose " + styles.eventDescription}>{description}</p> : null}
                <div className={styles.eventActions}>
                  <AddToCalendar title={event.title} googleUrl={googleCalendarUrl(event, siteUrl)} icsUrl={`/api/events/${event.slug}/ics`} />
                  {event.venue ? <a className={styles.linkButton} href={directionsUrl(event.venue)} target="_blank" rel="noopener noreferrer">
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 11 21 3l-8 18-2-8-8-2Z" /></svg>
                    Directions<span className="sr-only"> to {event.venue} (opens Google Maps)</span>
                  </a> : null}
                  <ShareEvent title={event.title} slug={event.slug} />
                </div>
              </div>
            </li>; })}</ul>
        </section>)}
      </section>
      <div className={styles.footNote}>Organising something? <SubmitEventModal variant="link" />. The desk checks every event before it appears here.</div>
    </>}
  </PageFrame>;
}
