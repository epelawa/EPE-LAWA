import { routeFor, type MapRoute, type MapPin, type MapPoint } from "./map-pins";

export const SAVED_MAP_PLACES_KEY = "epelawa_map_places_v1";
export const MAX_SAVED_MAP_PLACES = 20;
export type SavedMapPlace = MapPoint & { name: string };

export function mapPlace(value: unknown): SavedMapPlace | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.lat !== "number" || !Number.isFinite(v.lat) || Math.abs(v.lat) > 90 || typeof v.lng !== "number" || !Number.isFinite(v.lng) || Math.abs(v.lng) > 180 || typeof v.name !== "string") return null;
  const name = v.name.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return name ? { name, lat: Number(v.lat.toFixed(6)), lng: Number(v.lng.toFixed(6)) } : null;
}
export function sameMapPlace(a: MapPoint, b: MapPoint): boolean { return Math.abs(a.lat - b.lat) < 0.00001 && Math.abs(a.lng - b.lng) < 0.00001; }
export function parseSavedMapPlaces(raw: string | null): SavedMapPlace[] {
  if (!raw || raw.length > 16_384) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const places: SavedMapPlace[] = [];
    for (const value of parsed.slice(0, 100)) {
      const place = mapPlace(value);
      if (place && !places.some((p) => sameMapPlace(p, place))) places.push(place);
      if (places.length === MAX_SAVED_MAP_PLACES) break;
    }
    return places;
  } catch { return []; }
}

/** An explicit destination must win over whichever place an AI happened to list first. */
export function destinationFirst(pins: MapPin[], goal: { label: string; latitude?: number; longitude?: number } | null): MapPin[] {
  const point = goal ? mapPlace({ name: goal.label, lat: goal.latitude, lng: goal.longitude }) : null;
  if (!point) return pins;
  const known = pins.find((pin) => sameMapPlace(pin, point));
  return [known ?? { ...point, verified: false }, ...pins.filter((pin) => !sameMapPlace(pin, point))].slice(0, 12);
}

export function coordinatesShareUrl(point: SavedMapPlace): string {
  const url = new URL("https://www.google.com/maps/search/");
  url.searchParams.set("api", "1");
  url.searchParams.set("query", `${point.lat},${point.lng}`);
  return url.toString();
}

/** Explicit destination remains the arrival point even when starting at another answer pin. */
export function routeToDestination(pins: MapPin[], user: MapPoint | null, goal: { label: string; latitude?: number; longitude?: number } | null): MapRoute | null {
  const target = goal ? mapPlace({ name: goal.label, lat: goal.latitude, lng: goal.longitude }) : null;
  if (!target) return routeFor(pins, user);
  const from = user ? { ...user, name: "Your location" } : pins.find((pin) => !sameMapPlace(pin, target));
  return from ? { from, to: target } : null;
}
