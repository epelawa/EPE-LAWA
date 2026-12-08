/**
 * What the website's live map shows for an answer. Same rules as the app's Map
 * AI screen (mobile/src/features/map-ai/ask-answer.tsx), so a question gives
 * the same pins and the same route on both:
 *
 * - The newest answer's places that have a point become pins (at most 12,
 *   duplicates dropped); "I'm not sure" answers add the nearest known place.
 * - The picked destination joins them when it has a point of its own.
 * - The route runs from the visitor's position to the first pin, or, with no
 *   position, from the first pin to the last one.
 */

export type MapPoint = { lat: number; lng: number };
export type MapPin = MapPoint & { name: string; verified: boolean };
export type MapRoute = { from: MapPoint & { name: string }; to: MapPoint & { name: string } };
export type MapLayer = "light" | "streets" | "satellite";

export const MAP_LAYERS: readonly MapLayer[] = ["light", "streets", "satellite"];
export const MAP_LAYER_NAMES: Record<MapLayer, string> = { light: "Light map", streets: "Street map", satellite: "Satellite" };

/** Epe town centre: where the map rests until there is something to show. */
export const EPE_CENTER: MapPoint = { lat: 6.5841, lng: 3.9834 };
export const MAX_PINS = 12;

type PlaceLike = { name: string; latitude?: number; longitude?: number; pinSource?: string };
type ReplyLike = { places?: PlaceLike[]; unsure?: boolean; fallback?: boolean; nearestKnown?: PlaceLike | null; offTopic?: boolean };
type GoalLike = { label: string; latitude?: number; longitude?: number } | null | undefined;

function hasPoint(place: PlaceLike): place is PlaceLike & { latitude: number; longitude: number } {
  return typeof place.latitude === "number" && Number.isFinite(place.latitude)
    && typeof place.longitude === "number" && Number.isFinite(place.longitude)
    && Math.abs(place.latitude) <= 90 && Math.abs(place.longitude) <= 180;
}

export function pinsFor(reply: ReplyLike | null | undefined): MapPin[] {
  if (!reply || reply.offTopic) return [];
  const extra = (reply.unsure || reply.fallback) && reply.nearestKnown ? [reply.nearestKnown] : [];
  const seen = new Set<string>();
  return [...(reply.places ?? []), ...extra].filter(hasPoint).filter((place) => {
    const key = `${place.latitude.toFixed(5)},${place.longitude.toFixed(5)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, MAX_PINS).map((place) => ({ name: place.name, lat: place.latitude, lng: place.longitude, verified: place.pinSource === "verified" }));
}

/** The picked destination joins the pins when it has a point and no answer pin sits on it already. */
export function withGoal(pins: MapPin[], goal: GoalLike): MapPin[] {
  if (!goal || typeof goal.latitude !== "number" || typeof goal.longitude !== "number") return pins;
  const lat = goal.latitude, lng = goal.longitude;
  if (pins.some((pin) => Math.abs(pin.lat - lat) < 0.0005 && Math.abs(pin.lng - lng) < 0.0005)) return pins;
  return [...pins, { name: goal.label, lat, lng, verified: false }].slice(0, MAX_PINS);
}

export function routeFor(pins: MapPin[], user: MapPoint | null): MapRoute | null {
  const first = pins[0];
  if (!first) return null;
  if (user) return { from: { ...user, name: "Your location" }, to: { lat: first.lat, lng: first.lng, name: first.name } };
  const last = pins[pins.length - 1]!;
  if (pins.length < 2 || last === first) return null;
  return { from: { lat: first.lat, lng: first.lng, name: first.name }, to: { lat: last.lat, lng: last.lng, name: last.name } };
}

export function distanceText(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(meters >= 10_000 ? 0 : 1)} km`;
  return `${Math.round(meters / 10) * 10} m`;
}

export function durationText(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
}

/** The road route between two points (public OSRM, driving profile; no key, nothing about the visitor). */
export function osrmRouteUrl(route: MapRoute): string {
  const pair = (point: MapPoint) => `${point.lng.toFixed(5)},${point.lat.toFixed(5)}`;
  return `https://router.project-osrm.org/route/v1/driving/${pair(route.from)};${pair(route.to)}?overview=full&geometries=geojson&alternatives=false&steps=false`;
}

export function googleDirectionsUrl(route: MapRoute): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${route.from.lat},${route.from.lng}&destination=${route.to.lat},${route.to.lng}&travelmode=driving`;
}

export type RouteResult = { ok: boolean; seconds: number | null; meters: number; via: string };
