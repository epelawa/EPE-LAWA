"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { epeScopedQuery, insideEpeDivision } from "../../lib/epe-area";
import { closestQuestion } from "../../lib/map-aliases";
import { RotatingStatus } from "../../components/rotating-status";
import { coarse, findArea, LOCATION_QUESTION, needsLocation, type DestinationContext, type LocationContext } from "../../lib/map-location";
import { distanceText, durationText, googleDirectionsUrl, MAP_LAYER_NAMES, MAP_LAYERS, pinsFor, routeFor, withGoal, type MapLayer, type MapPoint, type RouteResult } from "../../lib/map-pins";
import { DestinationCard } from "./destination-card";
import type { LiveMapHandle, LivePosition } from "./live-map";
import { LocationCard, type GpsState } from "./location-card";
import styles from "./map-assistant.module.css";

// Leaflet (~40 KB) loads only in the browser, after the chat is on screen.
const LiveMap = dynamic(() => import("./live-map"), { ssr: false, loading: () => null });

type CoordinateSource = "verified" | "openstreetmap" | "dataset";
type Place = { name: string; query: string; latitude?: number; longitude?: number; pinSource?: CoordinateSource };
type Option = { mode: string; cost: string; time: string; note: string };
type Verified = { fares: string | null; hours: string | null };
type Reply = {
  answer: string;
  options?: Option[];
  places?: Place[];
  offTopic?: boolean;
  grounded?: boolean;
  unsure?: boolean;
  park?: string;
  followUps?: string[];
  verified?: Verified;
  nearestKnown?: Place | null;
  fallback?: boolean;
  needsLocation?: boolean;
};
type Turn = {
  role: "user" | "assistant";
  text: string;
  places?: Place[];
  options?: Option[];
  offTopic?: boolean;
  grounded?: boolean;
  unsure?: boolean;
  park?: string;
  followUps?: string[];
  verified?: Verified;
  nearestKnown?: Place | null;
  fallback?: boolean;
  /** Answered from the copy saved on this device, because the network was unavailable. */
  offline?: boolean;
  /** The assistant asked where the visitor is; the location card shows under this turn. */
  needsLocation?: boolean;
  typing?: boolean;
};
type GpsPoint = { latitude: number; longitude: number };
/** Where directions start: rounded GPS, or the area name the visitor typed. */
type DeviceOrigin = GpsPoint | { label: string };
type StreamEvent = { type: "status"; text: string } | { type: "delta"; text: string } | { type: "reset" } | { type: "reply"; reply: Reply } | { type: "error"; error: string };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript?: string }> & { isFinal?: boolean }> };
type RecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type NetworkInformationLike = { saveData?: boolean; effectiveType?: string; addEventListener?: (type: "change", listener: () => void) => void; removeEventListener?: (type: "change", listener: () => void) => void };

function speechRecognitionCtor(): (new () => RecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as Record<string, unknown>;
  const Ctor = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  return typeof Ctor === "function" ? (Ctor as new () => RecognitionLike) : null;
}

function connection(): NetworkInformationLike | null {
  return (navigator as unknown as { connection?: NetworkInformationLike }).connection ?? null;
}

/** Slow or data-saving connections get text-only answers automatically. */
function slowConnection(): boolean {
  const info = connection();
  return Boolean(info && (info.saveData || info.effectiveType === "slow-2g" || info.effectiveType === "2g"));
}

const HISTORY_KEY = "epelawa_map_history";
const LOW_DATA_KEY = "epelawa_map_lowdata";
const POPULAR_KEY = "epelawa_map_popular";
const LOCATION_KEY = "epelawa_map_location";
/** "1" when the visitor hid the live map; it stays hidden on their next visit. */
const MAP_HIDDEN_KEY = "epelawa_map_hidden";
/** Following ends by itself this close to the destination. */
const ARRIVED_METERS = 60;
/** Typed areas are kept until changed; a GPS fix is forgotten after a day. */
const GPS_LOCATION_TTL = 24 * 60 * 60 * 1000;

function loadLocation(): LocationContext | null {
  try {
    const raw = window.localStorage.getItem(LOCATION_KEY);
    const saved = raw ? (JSON.parse(raw) as LocationContext) : null;
    if (!saved || typeof saved !== "object") return null;
    if (saved.source === "manual") { const area = findArea(String(saved.label ?? "")); return area ? { source: "manual", label: area.name, kind: area.kind, approximate: true, updatedAt: Number(saved.updatedAt) || Date.now() } : null; }
    if (saved.source === "gps" && Number.isFinite(saved.latitude) && Number.isFinite(saved.longitude) && Date.now() - Number(saved.updatedAt) < GPS_LOCATION_TTL) {
      return { source: "gps", label: "Current location", approximate: true, latitude: coarse(Number(saved.latitude)), longitude: coarse(Number(saved.longitude)), updatedAt: Number(saved.updatedAt) };
    }
  } catch {}
  return null;
}

function saveLocation(value: LocationContext | null) {
  try {
    if (value) window.localStorage.setItem(LOCATION_KEY, JSON.stringify(value));
    else window.localStorage.removeItem(LOCATION_KEY);
  } catch {}
}

function originFor(location: LocationContext | null): DeviceOrigin | null {
  if (!location) return null;
  if (location.source === "gps" && typeof location.latitude === "number" && typeof location.longitude === "number") return { latitude: location.latitude, longitude: location.longitude };
  return location.source === "manual" ? { label: location.label } : null;
}

/** What the server is told: an area name, or GPS rounded to ~110 m. */
function locationPayload(location: LocationContext | null) {
  if (!location) return null;
  return location.source === "manual"
    ? { source: "manual", label: location.label }
    : { source: "gps", latitude: location.latitude, longitude: location.longitude };
}
const POPULAR_MAX_AGE = 3 * 24 * 60 * 60 * 1000;
const HISTORY_TTL = 10 * 24 * 60 * 60 * 1000;
const HISTORY_MAX = 30;
type HistoryEntry = { id: string; at: number; turns: Turn[] };
type SavedAnswer = { question: string; reply: Reply };

/** Four starter cards (2×2), each with a tiny icon. */
const SUGGESTIONS: ReadonlyArray<{ icon: "route" | "market" | "ride" | "clock"; label: string; question: string }> = [
  { icon: "route", label: "Best route from Lekki to Epe town", question: "What is the best route from Lekki to Epe town?" },
  { icon: "market", label: "Where is Oluwo Market?", question: "Where is Oluwo Market in Epe and how do I get there?" },
  { icon: "ride", label: "Bike or cab from Ajah to Epe?", question: "Bike, cab or bus from Ajah to Epe: which is better and how much?" },
];

/** Ten cool things to try, one tap each (owner request): real questions the assistant answers. */
const COOL_THINGS: ReadonlyArray<{ label: string; question: string }> = [
  { label: "Watch the map follow you", question: "How do I get to Epe Marina?" },
  { label: "See your live dot with the places", question: "Where is Oluwo Fish Market?" },
  { label: "Compare bike, cab and bus", question: "Bike, cab or bus from Epe to Ikorodu: which is best and how much?" },
  { label: "Find the nearest hospital fast", question: "Where is the nearest hospital to me and how far is it?" },
  { label: "Ask with a spelling that is not perfect", question: "How do I get to Noforija from Epe town?" },
  { label: "Tour a town before you go", question: "Tell me about Epe Marina: what is there and what can I do?" },
  { label: "Plan a night errand", question: "Which pharmacy in Epe opens at night?" },
  { label: "Check the rain before a trip", question: "Is it going to rain in Epe town today?" },
  { label: "Measure a long journey", question: "How far is Epe from Murtala Muhammed Airport, Lagos?" },
  { label: "Learn the towns along a road", question: "Which towns and villages are on the road between Epe and Ijebu-Ode?" },
  { label: "Know the fare before you leave", question: "How much is a keke from Epe garage to Noforija?" },
  { label: "Board from the right stop", question: "Where is the nearest bus stop or motor park to me, and which routes board from it?" },
  { label: "Compare two ways to a town", question: "What are two ways to get from Epe to Ijebu-Ode, and which one is faster?" },
  { label: "Find schools around an area", question: "Are there secondary schools around Epe town?" },
  { label: "Mosque or church nearby", question: "Where is the nearest mosque and the nearest church to me?" },
  { label: "Check when a place opens", question: "What time does Epe General Hospital open?" },
  { label: "See what an area is like", question: "What is Epe Marina like for a first visit on a weekend?" },
  { label: "Landmarks a newcomer should know", question: "Which landmarks should I know around Epe Garage?" },
  { label: "Cash out on the road", question: "Where can I withdraw cash near Epe market?" },
  { label: "Where the boats launch", question: "Where do fishermen launch boats on the lagoon near Epe?" },
  { label: "Buy fish in bulk", question: "Which market around Epe is best for buying fish in bulk, and when is it busiest?" },
  { label: "Which place is closer", question: "Is Poka closer to Epe town or to Ijebu-Ode?" },
  { label: "Roads to the expressway", question: "Which roads connect Epe town to the Lekki–Epe Expressway?" },
  { label: "What is at the waterfront", question: "What is at the Epe Marina waterfront and what can I do there?" },
  { label: "The Epe bridge", question: "How long is the Epe bridge and which places does it join?" },
  { label: "Market days", question: "Which markets around Epe hold on which days?" },
  { label: "Crossing by water", question: "Can I travel from Epe to Ikorodu by water, and from where?" },
  { label: "New estates and areas", question: "Which areas around Epe have new estates or developments?" },
  { label: "Walk it landmark by landmark", question: "Describe the way from Epe Garage to the Local Government Secretariat, landmark by landmark." },
  { label: "Last bus to Lagos", question: "Where do I board a bus to Lagos from Epe, and how late do they run?" },
];

/** One tap asks for the nearest of these: the same list as the app's Map AI (mobile map-tools QUICK_CATEGORIES). */
const QUICK_CATEGORIES: ReadonlyArray<{ key: string; label: string; question: string }> = [
  { key: "hospital", label: "Hospital", question: "Where is the nearest hospital to me?" },
  { key: "pharmacy", label: "Pharmacy", question: "Find the nearest pharmacy" },
  { key: "fuel", label: "Fuel", question: "Where is the nearest filling station?" },
  { key: "atm", label: "Bank & ATM", question: "Where is the nearest bank or ATM?" },
  { key: "market", label: "Market", question: "Which market is closest to me?" },
  { key: "food", label: "Food", question: "Where can I eat near me?" },
  { key: "hotel", label: "Hotel", question: "Find a hotel near me" },
  { key: "police", label: "Police", question: "Where is the nearest police station?" },
  { key: "park", label: "Motor park", question: "Where is the nearest motor park or bus stop?" },
];

/** Conversations wipe themselves after 10 days: every read and write drops expired ones first. */
function loadHistory(): HistoryEntry[] {
  let entries: HistoryEntry[] = [];
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    if (!Array.isArray(parsed)) return [];
    const floor = Date.now() - HISTORY_TTL;
    entries = parsed.flatMap((entry) => {
      const record = entry && typeof entry === "object" ? (entry as Record<string, unknown>) : null;
      const id = typeof record?.id === "string" ? record.id : "";
      const at = Number(record?.at);
      const turns = Array.isArray(record?.turns) ? (record.turns as Turn[]) : [];
      return id && Number.isFinite(at) && at > floor && turns.length ? [{ id, at, turns }] : [];
    });
    if (entries.length < parsed.length) {
      try { window.localStorage.setItem(HISTORY_KEY, JSON.stringify(entries)); } catch {}
    }
  } catch {
    return [];
  }
  return entries;
}

function saveHistoryTurn(id: string, turns: Turn[]) {
  if (!id || !turns.length) return;
  try {
    const rest = loadHistory().filter((entry) => entry.id !== id);
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify([{ id, at: Date.now(), turns: turns.filter((turn) => !turn.typing) }, ...rest].slice(0, HISTORY_MAX)));
  } catch {}
}

/** A conversation counts as real history only when a question got a proper, on-topic answer. */
function answeredPairs(entries: HistoryEntry[]): SavedAnswer[] {
  const pairs: SavedAnswer[] = [];
  for (const entry of entries) {
    entry.turns.forEach((turn, index) => {
      const previous = entry.turns[index - 1];
      if (turn.role !== "assistant" || turn.offTopic || turn.unsure || turn.offline || !previous || previous.role !== "user") return;
      if (previous.text.trim().split(/\s+/).length < 3) return;
      pairs.push({ question: previous.text, reply: { ...turn, answer: turn.text } });
    });
  }
  return pairs;
}

function loadPopular(): SavedAnswer[] {
  try {
    const raw = window.localStorage.getItem(POPULAR_KEY);
    const parsed = raw ? (JSON.parse(raw) as { at?: number; routes?: SavedAnswer[] }) : null;
    if (!parsed || !Array.isArray(parsed.routes) || Date.now() - Number(parsed.at) > POPULAR_MAX_AGE * 10) return [];
    return parsed.routes.filter((route) => typeof route?.question === "string" && typeof route?.reply?.answer === "string").slice(0, 20);
  } catch {
    return [];
  }
}

function coordinate(place: Place): string | null {
  const { latitude, longitude } = place;
  return typeof latitude === "number" && typeof longitude === "number" && insideEpeDivision(latitude, longitude)
    ? `${latitude.toFixed(6)},${longitude.toFixed(6)}`
    : null;
}

function directionsHref(place: Place, origin: DeviceOrigin | null) {
  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  if (origin) url.searchParams.set("origin", "label" in origin ? `${origin.label}, Nigeria` : `${origin.latitude.toFixed(3)},${origin.longitude.toFixed(3)}`);
  url.searchParams.set("destination", coordinate(place) ?? epeScopedQuery(place.query));
  return url.toString();
}

function googleMapHref(place: Place) {
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set("query", coordinate(place) ?? epeScopedQuery(place.query));
  return url.toString();
}

/** A Google Maps frame pinpointing the place; no Maps API key is used or required for this embed. */
function googleEmbedHref(place: Place) {
  const url = new URL("https://www.google.com/maps");
  url.searchParams.set("q", coordinate(place) ?? epeScopedQuery(place.query));
  url.searchParams.set("z", "15");
  url.searchParams.set("output", "embed");
  return url.toString();
}

/** WhatsApp share link (wa.me works on phones and WhatsApp Web). */
function whatsappHref(text: string) {
  const url = new URL("https://wa.me/");
  url.searchParams.set("text", text.slice(0, 1500));
  return url.toString();
}

/** Shared links never carry the visitor's own location. */
function placeShareText(place: Place, _origin: DeviceOrigin | null) {
  return `${place.name} — directions on Google Maps: ${directionsHref(place, null)}\n\nFound with EPE LAWA: https://epelawa.com/map`;
}

function answerShareText(turn: Turn) {
  const first = turn.places?.[0];
  const link = first ? `\n\n${first.name}: ${googleMapHref(first)}` : "";
  return `${turn.text}${link}\n\nFrom the EPE LAWA directions assistant: https://epelawa.com/map`;
}

function reportHref(turn: Turn, question: string) {
  const about = turn.places?.[0]?.name || turn.nearestKnown?.name || question;
  const params = new URLSearchParams({ about: about.slice(0, 120) });
  if (question) params.set("q", question.slice(0, 300));
  return `/map/contribute?${params.toString()}#map-corrections`;
}

const EARTH_RADIUS_KM = 6371;

function distanceKm(from: GpsPoint, to: GpsPoint): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const midLat = Math.sin(toRad(to.latitude - from.latitude) / 2) ** 2
    + Math.cos(toRad(from.latitude)) * Math.cos(toRad(to.latitude)) * Math.sin(toRad(to.longitude - from.longitude) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(midLat)));
}

function nearestPlaceIndex(places: Place[], origin: GpsPoint): number {
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  places.forEach((place, index) => {
    if (coordinate(place) === null || typeof place.latitude !== "number" || typeof place.longitude !== "number") return;
    const distance = distanceKm(origin, { latitude: place.latitude, longitude: place.longitude });
    if (distance < bestDistance) { bestDistance = distance; best = index; }
  });
  return best;
}

function pinStatusLabel(place: Place) {
  return place.pinSource === "verified"
    ? "Human-verified EPE LAWA location"
    : place.pinSource === "openstreetmap"
      ? "Map search pin · not staff-verified"
      : place.pinSource === "dataset"
        ? "Map data pin · not staff-verified"
        : "Unverified · opens a Google Maps search";
}

const DATE_FORMAT = new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

function verifiedLabel(iso: string | null | undefined, what: string) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return `${what} not yet verified by EPE LAWA`;
  return `${what} last verified ${DATE_FORMAT.format(new Date(iso))}`;
}

const HOURS_TEXT = /\bopen|\bclos|\bhours?\b|\b\d{1,2}(:\d{2})?\s?(am|pm)\b|market days?/i;

function modeIcon(mode: string): "bike" | "cab" | "bus" | "keke" | "boat" | "walk" {
  const text = mode.toLowerCase();
  if (/okada|bike|motorcycle/.test(text)) return "bike";
  if (/keke|tricycle|napep/.test(text)) return "keke";
  if (/boat|ferry|jetty|water/.test(text)) return "boat";
  if (/walk|foot/.test(text)) return "walk";
  if (/bus|danfo|brt|korope|coaster/.test(text)) return "bus";
  return "cab";
}

/* ---------- icons (decorative; every control also has a text label) ---------- */

function Svg({ children, size = 18 }: { children: ReactNode; size?: number }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{children}</svg>;
}
const PinPath = () => <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>;
function SuggestionIcon({ kind }: { kind: "route" | "market" | "ride" | "clock" }) {
  if (kind === "route") return <Svg><circle cx="6" cy="19" r="2.5" /><circle cx="18" cy="5" r="2.5" /><path d="M8.5 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.5" /></Svg>;
  if (kind === "market") return <Svg><path d="M4 9h16l-1.4-5H5.4L4 9Z" /><path d="M5 9v11h14V9" /><path d="M10 20v-6h4v6" /></Svg>;
  if (kind === "ride") return <Svg><circle cx="5.5" cy="17" r="3" /><circle cx="18.5" cy="17" r="3" /><path d="M5.5 17 9 9h5l4.5 8M9 9H7M14 9l1.5-3H18" /></Svg>;
  return <Svg><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>;
}
function ModeIcon({ kind }: { kind: ReturnType<typeof modeIcon> }) {
  if (kind === "bike") return <Svg size={20}><circle cx="5.5" cy="17" r="3" /><circle cx="18.5" cy="17" r="3" /><path d="M5.5 17 9 9h5l4.5 8M9 9H7M14 9l1.5-3H18" /></Svg>;
  if (kind === "bus") return <Svg size={20}><rect x="4" y="3" width="16" height="15" rx="2" /><path d="M4 11h16M8 21v-3M16 21v-3" /><circle cx="8" cy="15" r=".6" /><circle cx="16" cy="15" r=".6" /></Svg>;
  if (kind === "keke") return <Svg size={20}><path d="M3 15V8a3 3 0 0 1 3-3h7l4 5h2a2 2 0 0 1 2 2v3H3Z" /><circle cx="7" cy="17" r="2" /><circle cx="17" cy="17" r="2" /></Svg>;
  if (kind === "boat") return <Svg size={20}><path d="M3 17h18l-2.5 4h-13L3 17Z" /><path d="M12 3v12M12 4l6 9h-6" /></Svg>;
  if (kind === "walk") return <Svg size={20}><circle cx="13" cy="4" r="2" /><path d="m9 21 3-7 3 3v4M7 12l3-4 4 1 2 4" /></Svg>;
  return <Svg size={20}><path d="M5 16V11l2-5h10l2 5v5" /><path d="M3 16h18v3H3z" /><circle cx="7.5" cy="13" r=".6" /><circle cx="16.5" cy="13" r=".6" /></Svg>;
}
function WhatsAppIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2c-1.6 0-3.1-.4-4.4-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2c0 1.3.9 2.5 1.1 2.7.1.2 1.8 2.8 4.4 3.9 1.6.7 2.3.8 3.1.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.7-.6Z" /></svg>;
}

/** The EPE LAWA mark with a map-pin badge: the assistant's face on the greeting screen. */
function AssistantMark() {
  return <span className={styles.mark} aria-hidden="true">
    {/* eslint-disable-next-line @next/next/no-img-element -- the decorative brand artwork, tiny and cached */}
    <img src="/brand-mark-128.webp" alt="" width={52} height={45} decoding="async" />
    <span className={styles.markPin}><Svg size={14}><PinPath /></Svg></span>
  </span>;
}

function MicIcon() {
  return <Svg size={20}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></Svg>;
}

/** One place: name, pin status, optional map preview, and the three actions people use most. */
function PlaceCard({ place, nearest, km, lowData, activeOrigin, onShowOnMap }: { place: Place; nearest?: boolean; km?: number | null; lowData: boolean; activeOrigin: DeviceOrigin | null; onShowOnMap?: (place: Place) => void }) {
  const point = coordinate(place);
  // With the live map open, a pinned place is shown there instead of a second (Google) map.
  const onLiveMap = Boolean(onShowOnMap && point);
  // Google's embed weighs ~1 MB and sets cookies, so it loads only when asked for.
  const [showMap, setShowMap] = useState(false);
  return <div className={styles.place}>
    <div className={styles.placeHead}>
      <span className={styles.pinIcon} aria-hidden="true"><Svg><PinPath /></Svg></span>
      <div>
        <strong>{place.name}</strong>
        <span className={styles.pinStatus}>{pinStatusLabel(place)}</span>
        {typeof km === "number" ? <span className={styles.distance}>
          <span>{`≈ ${km.toFixed(1)} km from you`}</span>
          {nearest ? <span className={styles.closestBadge}>Closest to you</span> : null}
        </span> : null}
      </div>
    </div>
    {onLiveMap ? <button type="button" className={styles.mapLoad} onClick={() => onShowOnMap?.(place)}>
      <Svg size={17}><path d="M12 21s7-6.6 7-12a7 7 0 1 0-14 0c0 5.4 7 12 7 12Z" /><circle cx="12" cy="9" r="2.5" /></Svg>
      <span>Show on map</span><span className="sr-only"> ({place.name})</span>
    </button> : lowData ? null : showMap ? <div className={styles.mapFrameWrap}>
      <iframe title={`Google Maps preview for ${place.name}`} src={googleEmbedHref(place)} loading="lazy" referrerPolicy="no-referrer-when-downgrade" sandbox="allow-same-origin allow-scripts allow-popups allow-forms" />
    </div> : <button type="button" className={styles.mapLoad} onClick={() => setShowMap(true)}>
      <Svg size={17}><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14" /></Svg>
      <span>Show map preview</span><span className="sr-only"> for {place.name} (loads Google Maps)</span>
    </button>}
    <div className={styles.placeActions}>
      <a className={styles.primaryAction} href={directionsHref(place, activeOrigin)} target="_blank" rel="noopener noreferrer">
        <Svg size={17}><path d="m3 11 18-8-8 18-2-8-8-2Z" /></Svg>
        <span>Directions</span>
        <span className="sr-only">{activeOrigin ? " from your location" : point ? " to the pinned place" : ""} (opens Google Maps in a new tab)</span>
      </a>
      <a className={styles.secondaryAction} href={googleMapHref(place)} target="_blank" rel="noopener noreferrer">
        <Svg size={17}><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14" /></Svg>
        <span>Open in Google Maps</span>
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
      <a className={`${styles.secondaryAction} ${styles.whatsapp}`} href={whatsappHref(placeShareText(place, activeOrigin))} target="_blank" rel="noopener noreferrer">
        <WhatsAppIcon />
        <span>Share via WhatsApp</span>
        <span className="sr-only"> (opens WhatsApp)</span>
      </a>
    </div>
  </div>;
}

export default function MapAssistant() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [location, setLocation] = useState<LocationContext | null>(null);
  const [originState, setOriginState] = useState<GpsState>("idle");
  const [locationOpen, setLocationOpen] = useState(false);
  // "To": where the visitor is going; every answer in this conversation is about it.
  const [goal, setGoalState] = useState<DestinationContext | null>(null);
  const goalRef = useRef<DestinationContext | null>(null);
  const [goalOpen, setGoalOpen] = useState(false);
  const setGoal = (next: DestinationContext | null) => { goalRef.current = next; setGoalState(next); };
  const [lowData, setLowData] = useState(false);
  // The live map (same as the app's Map AI screen): style, route summary, hide, follow.
  const [layer, setLayer] = useState<MapLayer>("light");
  const [routeResult, setRouteResult] = useState<RouteResult | null>(null);
  const [mapHidden, setMapHidden] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [following, setFollowing] = useState(false);
  const [livePosition, setLivePosition] = useState<LivePosition | null>(null);
  const watchRef = useRef<number | null>(null);
  const mapHandle = useRef<LiveMapHandle | null>(null);
  // Follow pressed before a location exists: the origin is fetched first, then following starts.
  const pendingFollow = useRef<MapPoint & { name: string } | null>(null);
  const [lowDataAuto, setLowDataAuto] = useState(false);
  const [speakingIndex, setSpeakingIndex] = useState<number | null>(null);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const conversationId = useRef("");
  const inputId = useId();
  const menuId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const lastQuestionRef = useRef("");
  const voiceRef = useRef<RecognitionLike | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    try { voiceRef.current?.stop(); } catch {}
    abortRef.current?.abort();
    if (watchRef.current !== null) navigator.geolocation?.clearWatch(watchRef.current);
  }, []);

  useEffect(() => {
    conversationId.current = `map-${Date.now()}`;
    setHistory(loadHistory());
    const saved = loadLocation();
    if (saved) { setLocation(saved); if (saved.source === "gps") setOriginState("granted"); }
    setVoiceSupported(speechRecognitionCtor() !== null);
    let stored: string | null = null;
    try { stored = window.localStorage.getItem(LOW_DATA_KEY); } catch {}
    if (stored === "1" || stored === "0") setLowData(stored === "1");
    else if (slowConnection()) { setLowData(true); setLowDataAuto(true); }
    try { setMapHidden(window.localStorage.getItem(MAP_HIDDEN_KEY) === "1"); } catch {}
    // A link such as /map?ask=How do I get to … (from a business page) fills the question in; the visitor
    // still presses send, so a shared link never spends an answer on its own.
    try {
      const asked = new URLSearchParams(window.location.search).get("ask")?.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 500);
      if (asked) { setText(asked); window.requestAnimationFrame(() => inputRef.current?.focus()); }
    } catch {}
    // Follow the connection while the visitor has not chosen for themselves.
    const info = connection();
    const onChange = () => {
      let chosen: string | null = null;
      try { chosen = window.localStorage.getItem(LOW_DATA_KEY); } catch {}
      if (chosen === "1" || chosen === "0") return;
      const slow = slowConnection();
      setLowData(slow);
      setLowDataAuto(slow);
    };
    info?.addEventListener?.("change", onChange);
    // Keep the most-asked routes on this device so they still answer offline.
    void fetch("/api/map/popular", { headers: { accept: "application/json" } })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { routes?: SavedAnswer[] } | null) => {
        if (!data?.routes?.length) return;
        try { window.localStorage.setItem(POPULAR_KEY, JSON.stringify({ at: Date.now(), routes: data.routes.slice(0, 20) })); } catch {}
      })
      .catch(() => undefined);
    return () => info?.removeEventListener?.("change", onChange);
  }, []);

  /* ---------- menu, history and settings ---------- */

  useEffect(() => {
    if (!menuOpen && !historyOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (historyOpen) closeHistory(); else { setMenuOpen(false); menuButtonRef.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen, historyOpen]);

  function openHistory() {
    setMenuOpen(false);
    setHistory(loadHistory());
    setHistoryOpen(true);
  }

  function closeHistory() {
    setHistoryOpen(false);
    menuButtonRef.current?.focus();
  }

  function clearHistory() {
    try { window.localStorage.removeItem(HISTORY_KEY); } catch {}
    setHistory([]);
    setNotice("Saved conversations wiped from this device.");
  }

  function toggleLowData() {
    setLowData((current) => {
      const next = !current;
      try { window.localStorage.setItem(LOW_DATA_KEY, next ? "1" : "0"); } catch {}
      return next;
    });
    setLowDataAuto(false);
  }

  function newChat() {
    if (busy) return;
    setMenuOpen(false);
    setTurns([]);
    setError("");
    setNotice("");
    setGoal(null);
    setGoalOpen(false);
    stopFollowing();
    conversationId.current = `map-${Date.now()}`;
    inputRef.current?.focus();
  }

  /* ---------- live map ---------- */

  function toggleMap() {
    setMapHidden((hidden) => {
      const next = !hidden;
      try { window.localStorage.setItem(MAP_HIDDEN_KEY, next ? "1" : "0"); } catch {}
      if (next) stopFollowing();
      return next;
    });
  }

  function nextLayer() {
    const next = MAP_LAYERS[(MAP_LAYERS.indexOf(layer) + 1) % MAP_LAYERS.length]!;
    setLayer(next);
    setNotice(`Map style: ${MAP_LAYER_NAMES[next]}.`);
  }

  function stopFollowing() {
    if (watchRef.current !== null) navigator.geolocation?.clearWatch(watchRef.current);
    watchRef.current = null;
    setFollowing(false);
    setLivePosition(null);
  }

  /**
   * Follow the way on the map: the blue dot moves with the visitor. The exact
   * position is drawn on this page only; it is never sent anywhere or saved.
   */
  function startFollowing(to: MapPoint & { name: string }) {
    if (!("geolocation" in navigator)) { setNotice("This browser cannot share your location, so the map cannot follow you."); return; }
    stopFollowing();
    setFollowing(true);
    setNotice(`Following the way to ${to.name}. Your position stays on this page.`);
    watchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const here = { lat: position.coords.latitude, lng: position.coords.longitude };
        const heading = typeof position.coords.heading === "number" && Number.isFinite(position.coords.heading) ? position.coords.heading : null;
        setLivePosition({ ...here, heading });
        if (distanceKm({ latitude: here.lat, longitude: here.lng }, { latitude: to.lat, longitude: to.lng }) * 1000 <= ARRIVED_METERS) {
          stopFollowing();
          setNotice(`You have arrived at ${to.name}.`);
        }
      },
      (error) => {
        stopFollowing();
        setNotice(error.code === error.PERMISSION_DENIED ? "Location is off for this site, so the map cannot follow you. You can still use Directions." : "Your position could not be found just now. Try again in the open, or use Directions.");
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 },
    );
  }

  /** Remember the location, and answer the question that was waiting for it. */
  function applyLocation(next: LocationContext | null, message: string) {
    setLocation(next);
    saveLocation(next);
    setNotice(message);
    setLocationOpen(false);
    if (!next) return;
    const at = turns.length - 1;
    const waiting = turns[at]?.role === "assistant" && turns[at]?.needsLocation ? turns[at - 1] : null;
    if (waiting?.role === "user" && !busy) void ask(waiting.text, turns.slice(0, at - 1), next);
  }

  /** Geolocation only after a tap, at low accuracy: an area is enough for directions. */
  function requestOrigin() {
    if (originState === "prompting") return;
    if (!("geolocation" in navigator)) { setOriginState("unavailable"); return; }
    setOriginState("prompting");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setOriginState("granted");
        applyLocation({ source: "gps", label: "Current location", approximate: true, latitude: coarse(position.coords.latitude), longitude: coarse(position.coords.longitude), updatedAt: Date.now() },
          "Directions will start from your approximate location. It stays on this device.");
      },
      (error) => { setOriginState(error.code === error.PERMISSION_DENIED ? "denied" : error.code === error.TIMEOUT ? "timeout" : "unavailable"); },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 },
    );
  }

  function chooseArea(area: string) {
    const found = findArea(area);
    if (!found) return;
    applyLocation({ source: "manual", label: found.name, kind: found.kind, approximate: true, updatedAt: Date.now() }, `Directions will start from ${found.name}.`);
  }

  function clearLocation() {
    setOriginState("idle");
    applyLocation(null, "Location forgotten.");
  }

  function originLabel() {
    if (originState === "prompting") return "Finding your location\u2026";
    if (location?.source === "gps" && typeof location.latitude === "number" && typeof location.longitude === "number") return insideEpeDivision(location.latitude, location.longitude) ? "Using your location (tap to change)" : "Using your location, outside Epe (tap to change)";
    if (location?.source === "manual") return `Your area: ${location.label} (tap to change)`;
    return "Set your location";
  }

  /* ---------- answer actions ---------- */

  async function copyAnswer(turn: Turn) {
    try {
      await navigator.clipboard.writeText(answerShareText(turn));
      setNotice("Answer copied to your clipboard.");
    } catch {
      setNotice("Copying is blocked in this browser. Long-press the answer to copy it.");
    }
  }

  function listenAnswer(turn: Turn, index: number) {
    const speech = window.speechSynthesis;
    if (!speech) { setNotice("Spoken answers are not available in this browser."); return; }
    if (speech.speaking) { speech.cancel(); setSpeakingIndex(null); return; }
    speech.cancel();
    const utterance = new SpeechSynthesisUtterance(turn.text);
    utterance.onend = () => setSpeakingIndex((current) => (current === index ? null : current));
    utterance.onerror = () => setSpeakingIndex(null);
    setSpeakingIndex(index);
    speech.speak(utterance);
  }

  function reopen(entry: HistoryEntry) {
    if (busy) return;
    setTurns(entry.turns.filter((turn) => !turn.typing));
    conversationId.current = entry.id;
    // Like the app: a reopened conversation starts without a destination.
    setGoal(null);
    setGoalOpen(false);
    stopFollowing();
    closeHistory();
    setError("");
    setNotice("");
  }

  /* ---------- asking ---------- */

  function finishTurn(next: Turn[], reply: Reply, offline = false) {
    const full: Turn = {
      role: "assistant",
      text: reply.answer,
      places: reply.places ?? [],
      options: reply.options ?? [],
      offTopic: reply.offTopic === true,
      grounded: reply.grounded === true,
      unsure: reply.unsure === true,
      park: reply.park ?? "",
      followUps: reply.followUps ?? [],
      verified: reply.verified,
      nearestKnown: reply.nearestKnown ?? null,
      fallback: reply.fallback === true,
      offline,
      needsLocation: reply.needsLocation === true,
    };
    const done = [...next, full];
    setTurns(done);
    saveHistoryTurn(conversationId.current, done);
    setHistory(loadHistory());
  }

  /** Offline: answer from the most-asked routes kept on this device, or from this device's own history. */
  function answerOffline(next: Turn[], question: string): boolean {
    const saved = closestQuestion(question, [...loadPopular(), ...answeredPairs(loadHistory())]);
    if (!saved) return false;
    finishTurn(next, saved.reply, true);
    return true;
  }

  async function ask(question: string, base: Turn[] = turns, where: LocationContext | null = location) {
    const clean = question.replace(/\s+/g, " ").trim().slice(0, 500);
    if (!clean || busy) return;
    if (listening) stopVoice();
    const prior = base.filter((turn) => !turn.typing);
    const askedWhere = prior.at(-1)?.role === "assistant" && prior.at(-1)?.needsLocation === true;
    // "Which area are you currently in?" answered with a known area: remember it and answer the original question.
    if (askedWhere && prior.at(-2)?.role === "user") {
      const area = findArea(clean.replace(/^(i(['’]m| am) (in|at)|in|at)\s+/i, "").replace(/[.!]+$/, ""));
      if (area) {
        const chosen: LocationContext = { source: "manual", label: area.name, kind: area.kind, approximate: true, updatedAt: Date.now() };
        setLocation(chosen);
        saveLocation(chosen);
        return ask(prior.at(-2)!.text, prior.slice(0, -2), chosen);
      }
    }
    const next: Turn[] = [...prior, { role: "user", text: clean }];
    // The starting point matters and is unknown: ask first, without a network round trip.
    if (!where && !askedWhere && needsLocation(clean)) {
      lastQuestionRef.current = clean;
      setText("");
      setError("");
      finishTurn(next, { answer: LOCATION_QUESTION, needsLocation: true });
      return;
    }
    lastQuestionRef.current = clean;
    setTurns(next);
    setText("");
    setError("");
    setNotice("");
    setStatus("Connecting\u2026");
    setBusy(true);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      if (!answerOffline(next, clean)) setError("You're offline, and there's no saved answer for that question yet. Try again when you're connected.");
      setBusy(false);
      setStatus("");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    let streamedText = "";
    let finished = false;
    const showStreaming = (value: string) => setTurns([...next, { role: "assistant", text: value, typing: true }]);
    try {
      const response = await fetch("/api/map/assistant", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/x-ndjson" },
        signal: controller.signal,
        body: JSON.stringify({
          // The conversation is remembered: the server reads the last 10 turns.
          turns: next.slice(-10).map(({ role, text: body }) => ({ role, text: body })),
          location: locationPayload(where),
          destination: goalRef.current ?? undefined,
        }),
      });
      if (!response.ok || !response.body) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        setError(data?.error ?? "The assistant could not answer just now. Please try again.");
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const handle = (line: string) => {
        if (!line.trim()) return;
        let event: StreamEvent;
        try { event = JSON.parse(line) as StreamEvent; } catch { return; }
        if (event.type === "status") setStatus(event.text);
        else if (event.type === "delta") { streamedText += event.text; showStreaming(streamedText); }
        else if (event.type === "reset") { streamedText = ""; setTurns(next); setStatus("Trying another way\u2026"); }
        else if (event.type === "reply") { finished = true; finishTurn(next, event.reply); }
        else if (event.type === "error") { finished = true; setTurns(next); setError(event.error); }
      };
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(handle);
      }
      handle(buffer);
      if (!finished) {
        setTurns(next);
        setError("The answer was cut off. Please try again.");
      }
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") return;
      setTurns(next);
      if (!answerOffline(next, clean)) setError("The connection dropped and there's no saved answer for that question. Check your connection and try again.");
    } finally {
      abortRef.current = null;
      setBusy(false);
      setStatus("");
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void ask(text);
  }

  function retry() {
    if (busy || !lastQuestionRef.current) return;
    const base = [...turns];
    while (base.length && base.at(-1)?.role === "user") base.pop();
    void ask(lastQuestionRef.current, base);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable)) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Homepage and app links open /map?ask=… : ask that question once, then tidy the address bar.
  const askedFromLinkRef = useRef(false);
  const [linkQuestion, setLinkQuestion] = useState("");
  useEffect(() => {
    if (askedFromLinkRef.current) return;
    askedFromLinkRef.current = true;
    const url = new URL(window.location.href);
    const question = (url.searchParams.get("ask") ?? "").trim().slice(0, 500);
    if (!question) return;
    url.searchParams.delete("ask");
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    setLinkQuestion(question);
  }, []);
  // Asked one render later, once the saved location from the mount effect is in state.
  useEffect(() => {
    if (!linkQuestion) return;
    setLinkQuestion("");
    void ask(linkQuestion);
  }, [linkQuestion]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---------- voice input ---------- */

  function stopVoice() {
    try { voiceRef.current?.stop(); } catch {}
    voiceRef.current = null;
    setListening(false);
  }

  const VOICE_ERRORS: Record<string, string> = {
    "not-allowed": "Microphone blocked. Allow microphone access for epelawa.com in your browser settings, then tap Speak again.",
    "service-not-allowed": "Voice input is turned off in this browser. Please type your question instead.",
    "no-speech": "I didn't hear anything. Tap Speak and talk after the beep.",
    "audio-capture": "No microphone was found on this device.",
    network: "Voice input needs an internet connection. Please type your question instead.",
  };

  function toggleVoice() {
    if (listening) { stopVoice(); return; }
    if (busy) return;
    const Ctor = speechRecognitionCtor();
    if (!Ctor) {
      setNotice("Voice input is not available in this browser. Please type your question instead.");
      inputRef.current?.focus();
      return;
    }
    const recognition = new Ctor();
    const base = text;
    let fallbackTried = false;
    let heard = false;
    recognition.lang = "en-NG";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      let transcript = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) transcript += event.results[index]?.[0]?.transcript ?? "";
      if (!transcript) return;
      heard = true;
      setText(`${base}${base && !base.endsWith(" ") ? " " : ""}${transcript}`.replace(/\s+/g, " ").trimStart().slice(0, 500));
    };
    recognition.onerror = (event) => {
      if (event.error === "language-not-supported" && !fallbackTried) {
        fallbackTried = true;
        recognition.lang = "en-US";
        try { recognition.start(); return; } catch { stopVoice(); return; }
      }
      if (event.error && event.error !== "aborted") setNotice(VOICE_ERRORS[event.error] ?? "Voice input stopped. Please try again or type your question.");
      stopVoice();
    };
    recognition.onend = () => {
      voiceRef.current = null;
      setListening(false);
      if (heard) {
        setNotice("Check the words, then tap Send.");
        inputRef.current?.focus();
      }
    };
    voiceRef.current = recognition;
    setListening(true);
    setNotice("");
    try { recognition.start(); } catch { stopVoice(); setNotice("Voice input could not start. Please type your question instead."); }
  }

  /* ---------- render ---------- */

  const empty = !turns.length && !busy && !error;
  const recentQuestions = empty ? [...new Set(answeredPairs(history).map((pair) => pair.question))].slice(0, 3) : [];
  const activeOrigin = originFor(location);
  const gpsOrigin = activeOrigin && "latitude" in activeOrigin ? activeOrigin : null;
  const lastAssistant = turns.reduce((found, turn, index) => (turn.role === "assistant" && !turn.typing ? index : found), -1);
  const questionFor = (index: number) => {
    for (let at = index - 1; at >= 0; at -= 1) if (turns[at]?.role === "user") return turns[at]!.text;
    return "";
  };
  // The newest answer drives the map: its places are pins and the route is drawn to the first one.
  const rawPins = withGoal(pinsFor(lastAssistant >= 0 ? turns[lastAssistant] : null), goal);
  const pinsKey = JSON.stringify(rawPins);
  const pins = useMemo(() => rawPins, [pinsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const userPoint = useMemo<MapPoint | null>(() => (gpsOrigin ? { lat: gpsOrigin.latitude, lng: gpsOrigin.longitude } : null), [gpsOrigin?.latitude, gpsOrigin?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps
  const route = useMemo(() => routeFor(pins, userPoint), [pins, userPoint]);
  const destinationPin = pins[0] ?? null;

  // A Follow tap that arrived before any location: once the origin lands (GPS granted via
  // requestOrigin), following starts by itself; a refusal clears the wish instead of nagging.
  useEffect(() => {
    if (originState === "denied" || originState === "unavailable" || originState === "timeout") { pendingFollow.current = null; return; }
    if (!userPoint || !pendingFollow.current) return;
    const target = pendingFollow.current;
    pendingFollow.current = null;
    startFollowing(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userPoint, originState]);

  const showMap = !lowData && !mapHidden && !mapFailed;
  const showOnMap = showMap ? (place: Place) => {
    if (typeof place.latitude !== "number" || typeof place.longitude !== "number") return;
    mapHandle.current?.focus({ lat: place.latitude, lng: place.longitude });
  } : undefined;

  return <section className={`${styles.root} page-full-bleed map-shell`} data-empty={empty ? "true" : "false"} data-map={showMap ? "true" : "false"} aria-labelledby="map-assistant-title">
    <header className={styles.topbar}>
      <p className={styles.topbarTitle}><span className={styles.topbarPin} aria-hidden="true"><Svg size={15}><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8Z" /><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z" /></Svg></span>Map AI</p>
      <div className={styles.topbarActions}>
        {turns.length ? <button type="button" className={styles.iconButton} onClick={newChat} disabled={busy}>
          <Svg size={17}><path d="M12 5v14M5 12h14" /></Svg><span>New chat</span>
        </button> : null}
        <button type="button" ref={menuButtonRef} className={styles.iconButton} aria-haspopup="menu" aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined} onClick={() => setMenuOpen((open) => !open)}>
          <Svg size={18}><path d="M4 7h16M4 12h16M4 17h16" /></Svg><span>Menu</span>
        </button>
        {menuOpen ? <div id={menuId} className={styles.menu} role="menu" aria-label="Assistant menu">
          <button type="button" role="menuitem" className={styles.menuItem} onClick={openHistory}>
            <Svg size={17}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg><span>History</span>
          </button>
          {!lowData ? <button type="button" role="menuitemcheckbox" aria-checked={!mapHidden} className={styles.menuItem} onClick={() => { toggleMap(); setMenuOpen(false); }}>
            <Svg size={17}><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14" /></Svg>
            <span>Live map<small>{mapFailed ? "Could not load · check your connection" : mapHidden ? "Hidden · answers only" : "Shown · pins and the route"}</small></span>
            <span className={styles.switch} data-on={!mapHidden && !mapFailed ? "true" : "false"} aria-hidden="true" />
          </button> : null}
          <button type="button" role="menuitemcheckbox" aria-checked={lowData} className={styles.menuItem} onClick={toggleLowData}>
            <Svg size={17}><path d="M2 20h.01M7 20v-4M12 20v-8M17 20V8" /></Svg>
            <span>Low-data mode<small>{lowData ? (lowDataAuto ? "On · your connection looks slow" : "On · text and links only, no live map") : "Off · live map and previews shown"}</small></span>
            <span className={styles.switch} data-on={lowData ? "true" : "false"} aria-hidden="true" />
          </button>
          <a role="menuitem" className={styles.menuItem} href="/map/contribute">
            <Svg size={17}><path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z" /></Svg><span>Improve the map</span>
          </a>
        </div> : null}
      </div>
    </header>

    {showMap ? <div className={styles.mapPane}>
      <LiveMap
        pins={pins}
        user={userPoint}
        route={following ? null : route}
        layer={layer}
        live={livePosition}
        follow={following}
        handleRef={mapHandle}
        onRoute={setRouteResult}
        onPin={(name) => setNotice(name)}
        onLayerFallback={(to) => setLayer(to)}
        onFailed={() => { setMapFailed(true); setNotice("The map could not load, so answers show as text with Google Maps links."); }}
      />
      <div className={styles.tripChips}>
        <button type="button" className={styles.tripChip} onClick={() => { setGoalOpen(false); setLocationOpen((open) => !open); }} aria-expanded={locationOpen}
          aria-label={location ? `From: ${location.source === "gps" ? "My location" : location.label}. Change` : "Choose where you are"}>
          <Svg size={15}><PinPath /></Svg>
          <span data-empty={location ? undefined : "true"}>{location ? (location.source === "gps" ? "My location" : location.label) : "From: set your area"}</span>
        </button>
        <button type="button" className={styles.tripChip} onClick={() => { setLocationOpen(false); setGoalOpen((open) => !open); }} aria-expanded={goalOpen}
          aria-label={goal ? `To: ${goal.label}. Change` : "Choose where you are going"}>
          <Svg size={15}><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></Svg>
          <span data-empty={goal ? undefined : "true"}>{goal ? goal.label : "To: choose destination"}</span>
        </button>
      </div>
      <div className={styles.mapControls}>
        <button type="button" className={styles.mapButton} onClick={nextLayer} aria-label={`Map style: ${MAP_LAYER_NAMES[layer]}. Change`} title="Map style">
          <Svg size={20}><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 13 9 5 9-5" /></Svg>
        </button>
        {pins.length ? <button type="button" className={styles.mapButton} onClick={() => mapHandle.current?.fit()} aria-label="Show all places" title="Show all places">
          <Svg size={20}><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /></Svg>
        </button> : null}
        <button type="button" className={`${styles.mapButton} ${styles.mapLocate}`} data-on={userPoint ? "true" : "false"} disabled={originState === "prompting"}
          onClick={() => { if (userPoint) mapHandle.current?.focus(userPoint, 15); else requestOrigin(); }}
          aria-label={userPoint ? "Show my location" : "Use my location"} title={userPoint ? "Show my location" : "Use my location"}>
          <Svg size={20}><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></Svg>
        </button>
        <button type="button" className={styles.mapButton} onClick={toggleMap} aria-label="Hide the map" title="Hide the map">
          <Svg size={20}><path d="M6 6l12 12M18 6 6 18" /></Svg>
        </button>
      </div>
      {destinationPin && (route || following || !userPoint) ? <div className={styles.routeCard} role="status">
        <div className={styles.routeText}>
          {following ? <><strong>Following the way</strong><span>to {destinationPin.name}</span></>
            : route && routeResult?.ok && typeof routeResult.seconds === "number" ? <><strong>{durationText(routeResult.seconds)} · {distanceText(routeResult.meters)}</strong><span>{`by road to ${route.to.name}${routeResult.via ? ` via ${routeResult.via}` : ""}`}</span></>
            : route && routeResult ? <><strong>{distanceText(routeResult.meters)} in a straight line</strong><span>to {route.to.name} · the road route could not be drawn</span></>
            : route ? <><strong>Finding the road…</strong><span>to {route.to.name}</span></>
            : <><strong>To {destinationPin.name}</strong><span>Share your location to see the way from where you are.</span></>}
        </div>
        {following ? <button type="button" className={styles.routeAction} onClick={stopFollowing}>Stop</button>
          : <>
            <button type="button" className={styles.routeAction} disabled={originState === "prompting"}
              onClick={() => { if (userPoint) startFollowing(destinationPin); else { pendingFollow.current = destinationPin; requestOrigin(); } }}
              aria-label={userPoint ? `Follow the way to ${destinationPin.name}` : `Share my location and follow the way to ${destinationPin.name}`}>
              {userPoint ? "Follow" : "Follow from my location"}
            </button>
            <a className={styles.routeLink} href={route ? googleDirectionsUrl(route) : directionsHref({ name: destinationPin.name, query: destinationPin.name, latitude: destinationPin.lat, longitude: destinationPin.lng }, null)} target="_blank" rel="noopener noreferrer">Google Maps<span className="sr-only"> directions (opens in a new tab)</span></a>
          </>}
      </div> : null}
    </div> : !lowData && mapHidden ? <button type="button" className={styles.mapShow} onClick={toggleMap}>
      <Svg size={16}><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14" /></Svg><span>Show map{pins.length ? ` · ${pins.length} ${pins.length === 1 ? "place" : "places"}` : ""}</span>
    </button> : null}

    {historyOpen ? <div className={styles.historyPanel} role="dialog" aria-label="Assistant history">
      <div className={styles.historyHead}>
        <h2>History</h2>
        <div className={styles.historyHeadActions}>
          {history.length ? <button type="button" className={styles.historyClear} onClick={clearHistory}>Clear all</button> : null}
          <button type="button" className={styles.historyClose} onClick={closeHistory} aria-label="Close history">
            <Svg><path d="M6 6l12 12M18 6 6 18" /></Svg>
          </button>
        </div>
      </div>
      {history.length ? <ul className={styles.historyList}>
        {history.map((entry) => {
          const first = entry.turns.find((turn) => turn.role === "user")?.text ?? "Conversation";
          return <li key={entry.id}>
            <button type="button" className={styles.historyItem} onClick={() => reopen(entry)}>
              <strong>{first}</strong>
              <span>{new Date(entry.at).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", hour12: true, timeZone: "Africa/Lagos" })}</span>
            </button>
          </li>;
        })}
      </ul> : <p className={styles.historyEmpty}>No saved conversations yet. Chats are kept on this device only and wipe themselves after 10 days.</p>}
    </div> : null}

    <ol className={styles.log} tabIndex={0} aria-label="Map assistant conversation" aria-live="polite" aria-relevant="additions text">
      {empty ? <li className={styles.greeting}>
        <AssistantMark />
        <h1 id="map-assistant-title" className={styles.question}>Where do you want to go?</h1>
        <p className={styles.sub}>Routes, fares, opening hours and places anywhere in Epe Division, shown on the map. English, Yorùbá and Pidgin all work.</p>
        <div className={styles.categories} role="group" aria-label="Find the nearest">
          {QUICK_CATEGORIES.map((item) => <button key={item.key} type="button" className={styles.category} onClick={() => void ask(item.question)} aria-label={`Nearest ${item.label.toLowerCase()}`}>
            <span className={styles.categoryDot} aria-hidden="true" />{item.label}
          </button>)}
        </div>
        {recentQuestions.length ? <div className={styles.recent} role="group" aria-label="Your recent questions">
          <span className={styles.recentLabel}>Asked recently</span>
          {recentQuestions.map((question) => <button key={question} type="button" className={styles.chip} onClick={() => void ask(question)}>{question}</button>)}
        </div> : null}
        <span className={styles.recentLabel}>Try asking</span>
        <div className={styles.suggestions} role="group" aria-label="Suggested questions">
          {SUGGESTIONS.map((item) => <button key={item.label} type="button" className={styles.suggestion} onClick={() => void ask(item.question)}>
            <span className={styles.suggestionIcon} aria-hidden="true"><SuggestionIcon kind={item.icon} /></span>
            <span>{item.label}</span>
          </button>)}
        </div>
        <span className={styles.recentLabel}>10 cool things to try</span>
        <ol className={styles.coolList} role="group" aria-label="Ten cool things to try">
          {COOL_THINGS.map((item, index) => <li key={item.label} className={styles.coolItem}>
            <button type="button" className={styles.coolButton} onClick={() => void ask(item.question)}>
              <span className={styles.coolNumber} aria-hidden="true">{index + 1}</span>
              <span>{item.label}</span>
            </button>
          </li>)}
        </ol>
        {!location ? <LocationCard location={location} gps={originState} onUseGps={requestOrigin} onManual={chooseArea} onClear={clearLocation} /> : null}
      </li> : <li className="sr-only"><h1 id="map-assistant-title">Epe directions assistant</h1></li>}

      {turns.map((turn, index) => {
        if (turn.role === "user") return <li key={index} className={`${styles.message} ${styles.me}`}>
          <span className={styles.speaker}>You</span>
          <p>{turn.text}</p>
        </li>;
        const question = questionFor(index);
        const places = turn.places ?? [];
        const nearestIndex = gpsOrigin ? nearestPlaceIndex(places, gpsOrigin) : -1;
        const showHours = !turn.typing && !turn.offTopic && HOURS_TEXT.test(turn.text);
        return <li key={index} className={`${styles.message} ${styles.bot}`}>
          <span className={styles.speaker}>EPE LAWA assistant</span>
          <p data-streaming={turn.typing ? "true" : undefined}>{turn.text}</p>
          {turn.typing ? null : <>
            {turn.offline ? <span className={styles.badge}>Saved answer · you&apos;re offline</span> : null}
            {(turn.unsure || turn.fallback) && turn.nearestKnown ? <div className={styles.unsure}>
              <p className={styles.unsureTitle}>I&apos;m not sure — here&apos;s the nearest known place</p>
              <PlaceCard place={turn.nearestKnown} lowData={lowData} activeOrigin={activeOrigin} onShowOnMap={showOnMap} />
              <a className={styles.unsureLink} href={reportHref(turn, question)}>Know the right answer? Tell us and a reviewer will check it</a>
            </div> : null}
            {turn.needsLocation && index === lastAssistant && !location ? <LocationCard location={location} gps={originState} onUseGps={requestOrigin} onManual={chooseArea} onClear={clearLocation} intro="Share your location, or type the area you're in, and I'll answer from there." /> : null}
            {!turn.offTopic && turn.options?.length ? <div className={styles.fares} role="group" aria-label="Ways to travel, side by side">
              <p className={styles.faresHead}><strong>Ways to go</strong><span>Fares are estimates · {verifiedLabel(turn.verified?.fares, "fares")}</span></p>
              <ul className={styles.fareList}>
                {turn.options.map((option) => <li key={`${option.mode}-${option.cost}`} className={styles.fare}>
                  <span className={styles.fareIcon} aria-hidden="true"><ModeIcon kind={modeIcon(option.mode)} /></span>
                  <span className={styles.fareMode}>{option.mode}</span>
                  <span className={styles.fareCost}>{option.cost}</span>
                  <span className={styles.fareTime}>{option.time}</span>
                  {option.note ? <span className={styles.fareNote}>{option.note}</span> : null}
                </li>)}
              </ul>
              {turn.park ? <p className={styles.park}><Svg size={16}><PinPath /></Svg><span><strong>Board at:</strong> {turn.park}</span></p> : null}
            </div> : null}
            {showHours ? <p className={styles.verified}>{verifiedLabel(turn.verified?.hours, "Opening hours")}{turn.verified?.hours ? "" : " — confirm before you go"}</p> : null}
            {!turn.offTopic && places.length ? <div className={styles.places}>
              {places.map((place, placeIndex) => {
                const point = coordinate(place);
                const km = gpsOrigin && point && typeof place.latitude === "number" && typeof place.longitude === "number"
                  ? distanceKm(gpsOrigin, { latitude: place.latitude, longitude: place.longitude })
                  : null;
                return <PlaceCard key={`${place.name}-${place.query}`} place={place} km={km} nearest={placeIndex === nearestIndex} lowData={lowData} activeOrigin={activeOrigin} onShowOnMap={showOnMap} />;
              })}
            </div> : null}
            {!turn.offTopic && !turn.needsLocation ? <div className={styles.turnActions}>
              <a className={`${styles.turnAction} ${styles.whatsapp}`} href={whatsappHref(answerShareText(turn))} target="_blank" rel="noopener noreferrer"><WhatsAppIcon /><span>WhatsApp</span><span className="sr-only"> (share this answer)</span></a>
              <button type="button" className={styles.turnAction} onClick={() => void copyAnswer(turn)}>Copy</button>
              <button type="button" className={styles.turnAction} onClick={() => listenAnswer(turn, index)} aria-pressed={speakingIndex === index}>{speakingIndex === index ? "Stop" : "Listen"}</button>
              <a className={`${styles.turnAction} ${styles.report}`} href={reportHref(turn, question)}>
                <Svg size={15}><path d="M4 21V4h11l-1 4h6l-2 7h-9" /></Svg><span>Report wrong info</span>
              </a>
              {turn.grounded ? <span className={styles.badge}>Checked against live web search</span> : null}
            </div> : null}
            {index === lastAssistant && !busy && !turn.offTopic && turn.followUps?.length ? <div className={styles.quickReplies} role="group" aria-label="Quick replies">
              {turn.followUps.map((reply) => <button key={reply} type="button" className={styles.chip} onClick={() => void ask(reply)}>{reply}</button>)}
            </div> : null}
          </>}
        </li>;
      })}
      {busy && turns.at(-1)?.role === "user" ? <li className={`${styles.message} ${styles.bot}`} role="status">
        <span className={styles.thinking}><i /><i /><i /></span>
        <RotatingStatus live={status === "Connecting\u2026" ? null : status} className={styles.statusText} />
      </li> : null}
    </ol>

    <div className={styles.composer}>
      {error ? <p className={styles.error} role="alert">{error}{lastQuestionRef.current ? <button type="button" className={styles.retry} onClick={retry}>Try again</button> : null}</p> : null}
      {notice ? <p className={styles.notice} role="status">{notice}</p> : null}
      {locationOpen ? <LocationCard location={location} gps={originState} onUseGps={requestOrigin} onManual={chooseArea} onClear={clearLocation} autoFocus /> : null}
      {goalOpen ? <DestinationCard
        current={goal}
        places={(lastAssistant >= 0 ? turns[lastAssistant]?.places ?? [] : []).map(({ name, latitude, longitude }) => ({ name, latitude, longitude }))}
        onClose={() => setGoalOpen(false)}
        onPick={(next) => {
          setGoal(next);
          setGoalOpen(false);
          // Picking where to go is the question: ask the way there straight away.
          if (next && !busy) void ask(`How do I get to ${next.label}?`);
        }}
      /> : null}
      {goal && !goalOpen ? <p className={styles.goalLine} role="status">
        <span>Going to <strong>{goal.label}</strong></span>
        <button type="button" className={styles.locationLink} onClick={() => setGoal(null)} aria-label={`Clear destination ${goal.label}`}>Clear</button>
      </p> : null}
      {listening ? <p className={styles.listening} role="status"><span className={styles.listeningDot} aria-hidden="true" />Listening… speak now. Tap Stop when you&apos;re done.</p> : null}
      <form className={styles.form} onSubmit={submit}>
        <button type="button" className={styles.locate} data-state={location ? "granted" : originState} onClick={() => setLocationOpen((open) => !open)} aria-expanded={locationOpen} aria-label={originLabel()} title="Your location stays on this device and is only used to answer your questions.">
          <Svg size={20}><PinPath /></Svg>
        </button>
        <button type="button" className={styles.locate} data-state={goal ? "granted" : "idle"} onClick={() => setGoalOpen((open) => !open)} aria-expanded={goalOpen} aria-label={goal ? `Destination: ${goal.label}. Change` : "Choose where you are going"} title="Where are you going?">
          <Svg size={20}><path d="M5 21V4" /><path d="M5 4h11l-2 4 2 4H5" /></Svg>
        </button>
        <label htmlFor={inputId} className="sr-only">Ask about a road, market or landmark in Epe</label>
        <textarea id={inputId} name="question" ref={inputRef} rows={1} value={text} maxLength={500} enterKeyHint="send" placeholder="Ask about a place in Epe…" onChange={(event) => setText(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void ask(text); } }} />
        {voiceSupported ? <button type="button" className={styles.mic} data-listening={listening ? "true" : "false"} onClick={toggleVoice} aria-pressed={listening} aria-label={listening ? "Stop voice input" : "Speak your question"}>
          <MicIcon /><span className={styles.micLabel} aria-hidden="true">{listening ? "Stop" : "Speak"}</span>
        </button> : null}
        <button type="submit" className={styles.send} disabled={busy || !text.trim()} aria-label="Send">
          <Svg size={19}><path d="m22 2-7 20-4-9-9-4Z" /><path d="M22 2 11 13" /></Svg>
        </button>
      </form>
      <p className={styles.footnote}>AI can be wrong, so confirm fares and routes locally · <a href="/map/contribute">Improve the map</a></p>
    </div>
  </section>;
}
