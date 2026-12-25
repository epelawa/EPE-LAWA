/**
 * Pure helpers for Map AI's turn-132 upgrades (no React Native imports, so
 * they are tested on their own): quick categories, recent questions,
 * distances, arrival time, share links, saved places / recent destinations,
 * the nearest weather town and the rain line for a trip.
 */
import { modelTime } from "../weather/core";
import type { Conversation } from "./history-core";

export type QuickCategory = { key: string; label: string; icon: string; question: string };

/** One tap asks for the nearest of these — the things people look for most in Epe Division. */
export const QUICK_CATEGORIES: ReadonlyArray<QuickCategory> = [
  { key: "hospital", label: "Hospital", icon: "medkit-outline", question: "Where is the nearest hospital to me?" },
  { key: "pharmacy", label: "Pharmacy", icon: "bandage-outline", question: "Find the nearest pharmacy" },
  { key: "fuel", label: "Fuel", icon: "speedometer-outline", question: "Where is the nearest filling station?" },
  { key: "atm", label: "Bank & ATM", icon: "card-outline", question: "Where is the nearest bank or ATM?" },
  { key: "market", label: "Market", icon: "basket-outline", question: "Which market is closest to me?" },
  { key: "food", label: "Food", icon: "restaurant-outline", question: "Where can I eat near me?" },
  { key: "hotel", label: "Hotel", icon: "bed-outline", question: "Find a hotel near me" },
  { key: "police", label: "Police", icon: "shield-outline", question: "Where is the nearest police station?" },
  { key: "park", label: "Motor park", icon: "bus-outline", question: "Where is the nearest motor park or bus stop?" },
];

/** The last questions asked on this phone (newest first, no repeats). */
export function recentQuestions(conversations: Conversation[], limit = 3): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const sorted = [...conversations].sort((a, b) => b.updatedAt - a.updatedAt);
  for (const conversation of sorted) {
    for (let i = conversation.messages.length - 1; i >= 0; i -= 1) {
      const message = conversation.messages[i]!;
      if (message.role !== "user") continue;
      const text = message.text.replace(/\s+/g, " ").trim();
      const key = text.toLowerCase();
      if (!text || seen.has(key)) continue;
      seen.add(key);
      out.push(text);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export type LatLngPoint = { lat: number; lng: number };

/** Great-circle distance in metres. */
export function distanceMeters(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** "about 4:05 pm" in Lagos time, for a trip that takes `seconds` from now. */
export function arrivalTime(seconds: number, now = Date.now()): string {
  const at = new Date(now + Math.max(0, seconds) * 1000);
  return new Intl.DateTimeFormat("en-GB", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" }).format(at).replace(/\s?([ap])\.?m\.?$/i, " $1m").toLowerCase();
}

/** A Google Maps link for one spot (opens in any maps app or browser). */
export function pointLink(point: LatLngPoint): string {
  return `https://www.google.com/maps/search/?api=1&query=${point.lat.toFixed(5)},${point.lng.toFixed(5)}`;
}

/** Google Maps directions between two spots. */
export function directionsLink(from: LatLngPoint, to: LatLngPoint): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${from.lat.toFixed(5)},${from.lng.toFixed(5)}&destination=${to.lat.toFixed(5)},${to.lng.toFixed(5)}&travelmode=driving`;
}

export type PlaceRef = { label: string; latitude?: number; longitude?: number };

const sameRef = (a: PlaceRef, b: PlaceRef) => a.label.trim().toLowerCase() === b.label.trim().toLowerCase();

/** Newest first, no duplicates, at most `max`. */
export function addRecent(list: PlaceRef[], item: PlaceRef, max = 6): PlaceRef[] {
  return [item, ...list.filter((x) => !sameRef(x, item))].slice(0, max);
}

/** Star / un-star a place (at most `max` saved). */
export function toggleSaved(list: PlaceRef[], item: PlaceRef, max = 20): PlaceRef[] {
  return list.some((x) => sameRef(x, item)) ? list.filter((x) => !sameRef(x, item)) : [item, ...list].slice(0, max);
}

export function isSaved(list: PlaceRef[], label: string): boolean {
  return list.some((x) => sameRef(x, { label }));
}

/** Clean what comes back from storage. */
export function sanitizePlaces(value: unknown, max = 20): PlaceRef[] {
  if (!Array.isArray(value)) return [];
  const out: PlaceRef[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const { label, latitude, longitude } = item as Record<string, unknown>;
    if (typeof label !== "string" || !label.trim()) continue;
    const ok = typeof latitude === "number" && typeof longitude === "number" && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
    out.push(ok ? { label: label.slice(0, 120), latitude, longitude } : { label: label.slice(0, 120) });
    if (out.length >= max) break;
  }
  return out;
}

type Town = { id: string; name: string; latitude: number; longitude: number };

/** The weather town for a destination: by name first, otherwise the closest one within `maxKm`. */
export function weatherTownFor<T extends Town>(towns: readonly T[], target: PlaceRef | null, maxKm = 8): T | null {
  if (!target) return null;
  const name = target.label.trim().toLowerCase().replace(/\s+town$/, "");
  const byName = towns.find((t) => t.name.toLowerCase().replace(/\s+town$/, "") === name);
  if (byName) return byName;
  if (typeof target.latitude !== "number" || typeof target.longitude !== "number") return null;
  let best: T | null = null;
  let bestM = maxKm * 1000;
  for (const town of towns) {
    const m = distanceMeters({ lat: target.latitude, lng: target.longitude }, { lat: town.latitude, lng: town.longitude });
    if (m <= bestM) { best = town; bestM = m; }
  }
  return best;
}

type Hour = { time: string; temperature: number | null; rainChance: number | null };

/** Probabilistic trip guidance only with three consecutive, valid hourly forecasts. */
export function tripWeatherLine(town: string, hours: readonly Hour[], now = Date.now()): string | null {
  const start = Math.floor(now / 3600_000) * 3600_000;
  const ahead = [0, 1, 2].map((offset) => hours.find((h) => modelTime(h.time) === start + offset * 3600_000));
  if (ahead.some((h) => !h || h.rainChance === null || !Number.isFinite(h.rainChance) || h.rainChance < 0 || h.rainChance > 100)) return null;
  const chance = Math.max(...ahead.map((h) => h!.rainChance!));
  if (chance >= 50) return `Rain likely in ${town} in the next 3 hours (${Math.round(chance)}%)`;
  const temp = ahead[0]!.temperature;
  const temperature = temp !== null && Number.isFinite(temp) ? ` ${Math.round(temp)}°` : "";
  return `${town}${temperature} · ${chance >= 25 ? `${Math.round(chance)}% chance of rain` : `low rain chance (${Math.round(chance)}%)`} over the next 3 hours`;
}
