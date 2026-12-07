/**
 * Journey maths, kept free of React and native modules so it can be tested:
 * distances, travel-time estimates per mode, the "3.2 km away · about 9 min by
 * car" line, OSRM route parsing (steps → spoken instructions), progress along
 * the route, off-route detection and arrival.
 *
 * Times: driving uses the router's free-flow time; walking and okada are
 * estimates from typical speeds, and the app always says "about".
 */

export type LatLng = { lat: number; lng: number };
export type TravelMode = "driving" | "walking" | "okada";

export const TRAVEL_MODES: ReadonlyArray<{ value: TravelMode; label: string; by: string; icon: "car-outline" | "walk-outline" | "bicycle-outline" }> = [
  { value: "driving", label: "Driving", by: "by car", icon: "car-outline" },
  { value: "walking", label: "Walking", by: "on foot", icon: "walk-outline" },
  { value: "okada", label: "Okada", by: "by okada", icon: "bicycle-outline" },
];

/** Average speeds (m/s) used when the router has no time for the mode. */
const SPEED: Record<TravelMode, number> = { driving: 30 / 3.6, walking: 4.8 / 3.6, okada: 26 / 3.6 };
/** Okada weaves through traffic: a little quicker than the car's free-flow time on the same road. */
const OKADA_FACTOR = 0.85;

/** Within this many metres of the destination the journey has arrived. */
export const ARRIVAL_METERS = 50;
/** Further than this from the route line (and for a few fixes) means a re-route. */
export const OFF_ROUTE_METERS = 60;

export function haversine(a: LatLng, b: LatLng): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return "";
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  return `${(meters / 1000).toFixed(meters >= 10_000 ? 0 : 1)} km`;
}

export function formatMinutes(seconds: number): string {
  const m = Math.max(1, Math.round(seconds / 60));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

/** Seconds for the distance in this mode. `drivingSeconds` is the router's car time for the same route, if known. */
export function travelSeconds(meters: number, mode: TravelMode, drivingSeconds?: number | null): number {
  if (mode === "driving" && drivingSeconds && drivingSeconds > 0) return drivingSeconds;
  if (mode === "okada" && drivingSeconds && drivingSeconds > 0) return drivingSeconds * OKADA_FACTOR;
  return meters / SPEED[mode];
}

/** "3.2 km away · about 9 min by car". */
export function awayLine(meters: number, mode: TravelMode, drivingSeconds?: number | null): string {
  const by = TRAVEL_MODES.find((m) => m.value === mode)?.by ?? "";
  return `${formatDistance(meters)} away · about ${formatMinutes(travelSeconds(meters, mode, drivingSeconds))} ${by}`;
}

/** Arrival clock time in Lagos, e.g. "14:35". */
export function etaClock(secondsFromNow: number, now = Date.now()): string {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Africa/Lagos" }).format(new Date(now + secondsFromNow * 1000));
}

// ---------- routes ----------

export type RouteStep = { at: LatLng; meters: number; instruction: string; street: string };
export type JourneyRoute = { line: LatLng[]; meters: number; seconds: number; steps: RouteStep[]; source: "router" | "straight" };

type OsrmStep = { distance?: number; name?: string; maneuver?: { type?: string; modifier?: string; location?: [number, number]; exit?: number } };
type OsrmRoute = { distance?: number; duration?: number; geometry?: { coordinates?: Array<[number, number]> }; legs?: Array<{ steps?: OsrmStep[] }> };

const TURN: Record<string, string> = {
  left: "Turn left", right: "Turn right", "slight left": "Keep left", "slight right": "Keep right",
  "sharp left": "Turn sharp left", "sharp right": "Turn sharp right", straight: "Continue straight", uturn: "Make a U-turn",
};

/** One spoken sentence for an OSRM manoeuvre. */
export function instructionFor(step: OsrmStep): string {
  const type = step.maneuver?.type ?? "";
  const modifier = step.maneuver?.modifier ?? "";
  const street = (step.name ?? "").trim();
  const onto = street ? ` onto ${street}` : "";
  if (type === "depart") return street ? `Head off along ${street}` : "Start your journey";
  if (type === "arrive") return "You will arrive at your destination";
  if (type === "roundabout" || type === "rotary") {
    const exit = step.maneuver?.exit;
    return `At the roundabout, take the ${exit ? ordinal(exit) + " " : ""}exit${onto}`;
  }
  if (type === "merge") return `Merge${modifier.includes("left") ? " left" : modifier.includes("right") ? " right" : ""}${onto}`;
  if (type === "fork") return `${modifier.includes("left") ? "Keep left" : "Keep right"} at the fork${onto}`;
  if (type === "end of road") return `At the end of the road, ${(TURN[modifier] ?? "turn").toLowerCase()}${onto}`;
  if (type === "continue" || type === "new name") return street ? `Continue on ${street}` : "Continue straight";
  return `${TURN[modifier] ?? "Continue"}${onto}`;
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

/** Parses an OSRM /route response; null when it holds no usable route. */
export function parseOsrm(data: unknown): JourneyRoute | null {
  const route = (data as { routes?: OsrmRoute[] } | null)?.routes?.[0];
  const coords = route?.geometry?.coordinates;
  if (!route || !Array.isArray(coords) || coords.length < 2) return null;
  const line = coords.filter((c) => Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1])).map(([lng, lat]) => ({ lat, lng }));
  if (line.length < 2) return null;
  const steps: RouteStep[] = [];
  for (const step of route.legs?.[0]?.steps ?? []) {
    const loc = step.maneuver?.location;
    if (!Array.isArray(loc)) continue;
    steps.push({ at: { lat: loc[1], lng: loc[0] }, meters: Number(step.distance) || 0, instruction: instructionFor(step), street: (step.name ?? "").trim() });
  }
  return { line, meters: Number(route.distance) || 0, seconds: Number(route.duration) || 0, steps, source: "router" };
}

/** A straight line when no router answers (shown and spoken as such). */
export function straightRoute(from: LatLng, to: LatLng): JourneyRoute {
  const meters = haversine(from, to);
  return { line: [from, to], meters, seconds: meters / SPEED.driving, steps: [{ at: from, meters, instruction: "Head towards your destination", street: "" }, { at: to, meters: 0, instruction: "You will arrive at your destination", street: "" }], source: "straight" };
}

/** Distance (m) from a point to a segment, on a local flat projection (fine at town scale). */
function toSegment(p: LatLng, a: LatLng, b: LatLng): { meters: number; t: number } {
  const k = Math.cos((p.lat * Math.PI) / 180) * 111_320;
  const ax = a.lng * k, ay = a.lat * 110_540, bx = b.lng * k, by = b.lat * 110_540, px = p.lng * k, py = p.lat * 110_540;
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  const x = ax + t * dx, y = ay + t * dy;
  return { meters: Math.hypot(px - x, py - y), t };
}

export type Progress = { offRoute: number; remaining: number; segment: number; nextStep: RouteStep | null; toNextStep: number; arrived: boolean };

/** Where the person is along the route: distance off it, metres left, the next manoeuvre and arrival. */
export function progressOn(route: JourneyRoute, at: LatLng, destination: LatLng): Progress {
  let best = { meters: Infinity, segment: 0, t: 0 };
  for (let i = 0; i < route.line.length - 1; i += 1) {
    const hit = toSegment(at, route.line[i]!, route.line[i + 1]!);
    if (hit.meters < best.meters) best = { meters: hit.meters, segment: i, t: hit.t };
  }
  const direct = haversine(at, destination);
  let remaining = haversine(at, route.line[best.segment + 1] ?? route.line[best.segment]!);
  for (let i = best.segment + 1; i < route.line.length - 1; i += 1) remaining += haversine(route.line[i]!, route.line[i + 1]!);
  if (route.source === "straight") remaining = direct;
  // The next manoeuvre is the first step point ahead of us along the line.
  let nextStep: RouteStep | null = null;
  let toNextStep = 0;
  for (const step of route.steps.slice(1)) {
    const along = indexAlong(route.line, step.at);
    if (along > best.segment || (along === best.segment && best.t < 0.98)) {
      const gap = haversine(at, step.at);
      if (gap > 8 || step === route.steps[route.steps.length - 1]) { nextStep = step; toNextStep = gap; break; }
    }
  }
  return { offRoute: best.meters, remaining: Math.max(direct, remaining), segment: best.segment, nextStep, toNextStep, arrived: direct <= ARRIVAL_METERS };
}

function indexAlong(line: LatLng[], point: LatLng): number {
  let bestIndex = 0, bestMeters = Infinity;
  for (let i = 0; i < line.length; i += 1) {
    const m = haversine(line[i]!, point);
    if (m < bestMeters) { bestMeters = m; bestIndex = i; }
  }
  return Math.max(0, bestIndex - 1);
}

/** "In 200 m, turn left onto Lagos Road" — or just the instruction when it is close. */
export function spokenNext(step: RouteStep | null, meters: number): string {
  if (!step) return "";
  if (meters < 40) return step.instruction;
  return `In ${formatDistance(meters)}, ${step.instruction.charAt(0).toLowerCase()}${step.instruction.slice(1)}`;
}

/** Router URL per mode. Driving and okada use the car network; walking uses a foot router. */
export function routerUrl(from: LatLng, to: LatLng, mode: TravelMode): string {
  const pair = `${from.lng.toFixed(6)},${from.lat.toFixed(6)};${to.lng.toFixed(6)},${to.lat.toFixed(6)}`;
  const query = "?overview=full&geometries=geojson&steps=true&alternatives=false";
  if (mode === "walking") return `https://routing.openstreetmap.de/routed-foot/route/v1/foot/${pair}${query}`;
  return `https://router.project-osrm.org/route/v1/driving/${pair}${query}`;
}

/** Cache key for a route: ~100 m grid at both ends, per mode. */
export function routeCacheKey(from: LatLng, to: LatLng, mode: TravelMode): string {
  const r = (n: number) => n.toFixed(3);
  return `${mode}:${r(from.lat)},${r(from.lng)}>${r(to.lat)},${r(to.lng)}`;
}
