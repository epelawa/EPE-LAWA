/**
 * Journey mode for Map AI: live distance and ETA, then turn-by-turn guidance to
 * one destination.
 *
 * - Location is used only while the Map page or a journey is open, held in
 *   memory, and never sent to EPE LAWA or stored. Routes come from public
 *   OpenStreetMap routers (only the two end points are sent to them).
 * - When the screen locks, guidance keeps going: Android runs a "Journey in
 *   progress" foreground service (permission type `location`) with a visible
 *   notification until the journey stops. Android does NOT request
 *   ACCESS_BACKGROUND_LOCATION — Android treats a running foreground service as
 *   foreground location access, so the journey keeps guiding with the screen off
 *   without that permission. iOS keeps using "Allow all the time", which is
 *   unchanged. Without either, guidance pauses in the background and resumes
 *   when the app is opened.
 * - Spoken guidance (phone text-to-speech) with mute; re-route after leaving
 *   the route; arrival within ~50 m is announced and notified.
 * - Routes are cached on this phone for a week (end points rounded to ~100 m),
 *   so a repeated trip or a weak signal still shows a route.
 */
import { AppState, Linking, Platform } from "react-native";
import { create } from "zustand";
import * as Location from "expo-location";
import * as TaskManager from "expo-task-manager";
import * as Speech from "expo-speech";
import * as Notifications from "expo-notifications";
import { readJson, writeJson } from "../../lib/storage";
import { confirmDialog } from "../../components/ui/dialog";
import {
  ARRIVAL_METERS, OFF_ROUTE_METERS, awayLine, formatDistance, haversine, parseOsrm, progressOn, routeCacheKey, routerUrl, spokenNext, straightRoute, travelSeconds,
  type JourneyRoute, type LatLng, type RouteStep, type TravelMode,
} from "./engine";

export const JOURNEY_TASK = "epe-journey-location";
const CACHE_FILE = "journey-routes.v1";
const CACHE_MAX = 40;
const CACHE_DAYS = 7;

export type Destination = LatLng & { name: string; phone?: string | null; whatsapp?: string | null; slug?: string | null };
type Phase = "idle" | "preview" | "routing" | "active" | "arrived";

type JourneyState = {
  phase: Phase;
  mode: TravelMode;
  destination: Destination | null;
  position: LatLng | null;
  heading: number | null;
  route: JourneyRoute | null;
  remaining: number | null;
  seconds: number | null;
  next: RouteStep | null;
  toNext: number;
  muted: boolean;
  background: boolean;
  offline: boolean;
  note: string | null;
  permission: "unknown" | "granted" | "denied" | "blocked";
  /** Live distance line while previewing (before Start). */
  away: string | null;
  setMode: (mode: TravelMode) => void;
  preview: (destination: Destination) => Promise<void>;
  start: () => Promise<void>;
  stop: (reason?: "user" | "arrived") => Promise<void>;
  toggleMute: () => void;
  onFix: (fix: { latitude: number; longitude: number; heading?: number | null; accuracy?: number | null }) => void;
  close: () => Promise<void>;
};

let watcher: Location.LocationSubscription | null = null;
let offRouteFixes = 0;
let lastSpoken = "";
let lastSpokenAt = 0;
let rerouting = false;
let lastRouteAt = 0;

// ---------- route cache (on this phone) ----------

type Cached = { at: number; route: JourneyRoute };
let cache: Record<string, Cached> | null = null;
async function cacheGet(key: string): Promise<JourneyRoute | null> {
  if (!cache) cache = await readJson<Record<string, Cached>>(CACHE_FILE, {});
  const hit = cache[key];
  if (!hit || Date.now() - hit.at > CACHE_DAYS * 86_400_000) return null;
  return hit.route;
}
function cachePut(key: string, route: JourneyRoute): void {
  if (!cache) cache = {};
  cache[key] = { at: Date.now(), route };
  const keys = Object.keys(cache).sort((a, b) => cache![b]!.at - cache![a]!.at);
  for (const old of keys.slice(CACHE_MAX)) delete cache[old];
  void writeJson(CACHE_FILE, cache).catch(() => undefined);
}

async function fetchRoute(from: LatLng, to: LatLng, mode: TravelMode): Promise<{ route: JourneyRoute; offline: boolean }> {
  const key = routeCacheKey(from, to, mode);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(routerUrl(from, to, mode), { signal: controller.signal });
    const route = response.ok ? parseOsrm(await response.json()) : null;
    if (route) {
      cachePut(key, route);
      return { route, offline: false };
    }
  } catch {
    // Offline or the router is busy: try the cache, then a straight line.
  } finally {
    clearTimeout(timer);
  }
  const cached = await cacheGet(key);
  if (cached) return { route: cached, offline: true };
  return { route: straightRoute(from, to), offline: true };
}

function say(text: string, force = false): void {
  const state = useJourney.getState();
  if (!text || (state.muted && !force)) return;
  const now = Date.now();
  if (!force && text === lastSpoken && now - lastSpokenAt < 25_000) return;
  lastSpoken = text;
  lastSpokenAt = now;
  Speech.stop();
  Speech.speak(text, { language: "en-GB", rate: 0.98 });
}

async function notifyArrival(name: string): Promise<void> {
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title: "You have arrived", body: name, data: { url: "/map-ai" }, ...(Platform.OS === "android" ? { channelId: "journey" } : {}) } as Notifications.NotificationContentInput,
      trigger: null,
    });
  } catch {
    // Notifications are optional; the screen shows the arrival too.
  }
}

async function stopTracking(): Promise<void> {
  watcher?.remove();
  watcher = null;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(JOURNEY_TASK)) await Location.stopLocationUpdatesAsync(JOURNEY_TASK);
  } catch {
    // Not running.
  }
}

async function startWatch(): Promise<void> {
  if (watcher) return;
  watcher = await Location.watchPositionAsync(
    { accuracy: Location.LocationAccuracy.BestForNavigation, distanceInterval: 8, timeInterval: 3000 },
    (fix) => useJourney.getState().onFix({ latitude: fix.coords.latitude, longitude: fix.coords.longitude, heading: fix.coords.heading, accuracy: fix.coords.accuracy }),
  );
}

let backgroundDeclined = false;

/**
 * The prominent disclosure shown before asking for location "all the time" on iOS.
 * Android never asks for background location: its journey guidance runs from a
 * foreground service, which Google's location guidance counts as foreground
 * access even with the screen off, so no background permission is needed.
 */
export const BACKGROUND_LOCATION_DISCLOSURE =
  "EPE LAWA collects your location to keep giving turn-by-turn directions for this journey even when the app is closed or not in use. " +
  "It is used only while a journey is running, stops when you arrive or tap Stop, and is not stored with your account or shared. " +
  "On the next screen, choose \"Allow all the time\" to turn this on.";

async function backgroundDisclosure(): Promise<boolean> {
  const ok = await confirmDialog({
    title: "Keep guiding when the app is closed?",
    message: BACKGROUND_LOCATION_DISCLOSURE,
    confirmLabel: "Continue",
    cancelLabel: "Not now",
    icon: "navigate-outline",
  });
  if (!ok) backgroundDeclined = true;
  return ok;
}

async function startBackground(destination: Destination): Promise<boolean> {
  try {
    // Android: the foreground service below is what keeps location flowing with the
    // screen off, so no background-location grant is required or requested.
    // iOS: unchanged — it needs the "Allow all the time" grant first.
    if (Platform.OS !== "android") {
      const bg = await Location.getBackgroundPermissionsAsync();
      if (!bg.granted) return false;
    }
    await Location.startLocationUpdatesAsync(JOURNEY_TASK, {
      accuracy: Location.LocationAccuracy.BestForNavigation,
      distanceInterval: 10,
      timeInterval: 4000,
      showsBackgroundLocationIndicator: true,
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.OtherNavigation,
      foregroundService: {
        notificationTitle: "Journey in progress",
        notificationBody: `Guiding you to ${destination.name}. Open EPE LAWA to stop.`,
        notificationColor: "#294B91",
        killServiceOnDestroy: true,
      },
    });
    return true;
  } catch {
    return false;
  }
}

export const useJourney = create<JourneyState>((set, get) => ({
  phase: "idle",
  mode: "driving",
  destination: null,
  position: null,
  heading: null,
  route: null,
  remaining: null,
  seconds: null,
  next: null,
  toNext: 0,
  muted: false,
  background: false,
  offline: false,
  note: null,
  permission: "unknown",
  away: null,

  setMode: (mode) => {
    set({ mode });
    const { phase, position, destination, route } = get();
    if (position && destination) set({ away: awayLine(haversine(position, destination), mode, route?.source === "router" ? route.seconds : null) });
    // Walking uses a different road network: fetch a fresh route.
    if ((phase === "active" || phase === "preview") && position && destination) {
      void fetchRoute(position, destination, mode).then(({ route: next, offline }) => {
        if (get().destination !== destination) return;
        set({ route: next, offline });
        get().onFix({ latitude: position.lat, longitude: position.lng });
      });
    }
  },

  preview: async (destination) => {
    offRouteFixes = 0;
    set({ destination, phase: "preview", route: null, remaining: null, seconds: null, next: null, note: null, away: null });
    const current = await Location.getForegroundPermissionsAsync();
    if (!current.granted) {
      if (!current.canAskAgain) return set({ permission: "blocked" });
      const asked = await Location.requestForegroundPermissionsAsync();
      if (!asked.granted) return set({ permission: asked.canAskAgain ? "denied" : "blocked" });
    }
    set({ permission: "granted" });
    try {
      await startWatch();
      const last = await Location.getLastKnownPositionAsync().catch(() => null);
      if (last) get().onFix({ latitude: last.coords.latitude, longitude: last.coords.longitude });
    } catch {
      set({ note: "Location services are off. Turn them on to see the distance." });
    }
  },

  start: async () => {
    const { destination, position, mode } = get();
    if (!destination) return;
    if (!position) return set({ note: "Waiting for your location… move to an open area if it takes long." });
    set({ phase: "routing", note: null });
    const { route, offline } = await fetchRoute(position, destination, mode);
    if (get().destination !== destination) return;
    lastRouteAt = Date.now();
    set({ route, offline, phase: "active" });
    // Guidance with the screen locked. Android uses a foreground service
    // (`location` type) and deliberately never asks for background location, so
    // there is no disclosure or system prompt. iOS still needs "Allow all the
    // time", and Google Play requires a prominent disclosure accepted by the
    // member before that system request: shown each time we would ask, and a
    // "Not now" is respected for the rest of the session.
    let background = false;
    try {
      if (Platform.OS !== "android") {
        const bg = await Location.getBackgroundPermissionsAsync();
        if (!bg.granted && bg.canAskAgain && !backgroundDeclined && (await backgroundDisclosure())) await Location.requestBackgroundPermissionsAsync();
      }
      background = await startBackground(destination);
    } catch {
      background = false;
    }
    set({
      background,
      note: offline
        ? route.source === "straight" ? "You are offline: showing a straight line. Directions return when you are back online." : "You are offline: using the route saved on this phone."
        : background ? null : Platform.OS === "android"
          ? "Guidance pauses when you leave the app. Keep the journey notification running to continue with the screen off."
          : "Guidance pauses when you leave the app. Allow location \"all the time\" for EPE LAWA to keep it going.",
    });
    get().onFix({ latitude: position.lat, longitude: position.lng });
    const first = route.steps[0]?.instruction ?? "Start your journey";
    say(`${first}. ${formatDistance(route.meters)} to ${destination.name}.`, false);
  },

  stop: async (reason = "user") => {
    await stopTracking();
    Speech.stop();
    if (reason === "user") set({ phase: "preview", route: null, next: null, background: false, note: null });
    // Keep the foreground watcher for the live distance while the Map page stays open.
    if (reason === "user" && get().permission === "granted") void startWatch().catch(() => undefined);
  },

  toggleMute: () => {
    const muted = !get().muted;
    set({ muted });
    if (muted) Speech.stop();
  },

  onFix: (fix) => {
    const position = { lat: fix.latitude, lng: fix.longitude };
    const state = get();
    const heading = typeof fix.heading === "number" && fix.heading >= 0 ? fix.heading : state.heading;
    if (!state.destination) return set({ position, heading });
    const direct = haversine(position, state.destination);
    const away = awayLine(direct, state.mode, state.route?.source === "router" && state.mode !== "walking" ? (state.route.seconds * direct) / Math.max(1, state.route.meters) : null);
    if (state.phase !== "active" || !state.route) return set({ position, heading, away });

    const progress = progressOn(state.route, position, state.destination);
    const perMeter = state.route.source === "router" && state.route.meters > 0 ? state.route.seconds / state.route.meters : null;
    const seconds = travelSeconds(progress.remaining, state.mode, perMeter ? perMeter * progress.remaining : null);
    set({ position, heading, away, remaining: progress.remaining, seconds, next: progress.nextStep, toNext: progress.toNextStep });

    if (progress.arrived || direct <= ARRIVAL_METERS) {
      set({ phase: "arrived", next: null, remaining: 0, seconds: 0 });
      say(`You have arrived at ${state.destination.name}.`, false);
      void notifyArrival(state.destination.name);
      void stopTracking();
      return;
    }
    // Speak the next manoeuvre at ~300 m, ~100 m and when it is close.
    if (progress.nextStep) {
      const d = progress.toNextStep;
      if (d < 40 || (d > 80 && d < 130) || (d > 250 && d < 330)) say(spokenNext(progress.nextStep, d));
    }
    // Re-route after three fixes in a row well off the line (not more than every 20 s).
    if (state.route.source === "router" && progress.offRoute > OFF_ROUTE_METERS + (fix.accuracy && fix.accuracy > 30 ? fix.accuracy : 0)) offRouteFixes += 1;
    else offRouteFixes = 0;
    const straightStale = state.route.source === "straight" && Date.now() - lastRouteAt > 60_000;
    if ((offRouteFixes >= 3 || straightStale) && !rerouting && Date.now() - lastRouteAt > 20_000) {
      rerouting = true;
      offRouteFixes = 0;
      lastRouteAt = Date.now();
      if (!straightStale) say("Finding a new route.");
      void fetchRoute(position, state.destination, state.mode).then(({ route, offline }) => {
        rerouting = false;
        if (get().phase !== "active") return;
        set({ route, offline, note: offline ? "You are offline: the route may be out of date." : null });
      }).catch(() => { rerouting = false; });
    }
  },

  close: async () => {
    await stopTracking();
    Speech.stop();
    set({ phase: "idle", destination: null, route: null, position: null, remaining: null, seconds: null, next: null, away: null, note: null, background: false });
  },
}));

/** Location fixes while the screen is locked (only during a journey, with permission). */
TaskManager.defineTask(JOURNEY_TASK, async ({ data, error }) => {
  if (error || !data) return;
  const locations = (data as { locations?: Location.LocationObject[] }).locations ?? [];
  const last = locations[locations.length - 1];
  if (last) useJourney.getState().onFix({ latitude: last.coords.latitude, longitude: last.coords.longitude, heading: last.coords.heading, accuracy: last.coords.accuracy });
});

/** If the app was killed mid-journey the service is stopped on the next launch (no orphan notification). */
export async function cleanUpJourneyOnLaunch(): Promise<void> {
  try {
    if (useJourney.getState().phase !== "active" && (await Location.hasStartedLocationUpdatesAsync(JOURNEY_TASK))) await Location.stopLocationUpdatesAsync(JOURNEY_TASK);
  } catch {
    // Nothing to clean.
  }
}

AppState.addEventListener("change", (next) => {
  // Without background permission, re-attach the foreground watcher when the app returns.
  const state = useJourney.getState();
  if (next === "active" && (state.phase === "active" || state.phase === "preview") && state.permission === "granted" && !watcher) void startWatch().catch(() => undefined);
});

export function openLocationSettings(): void {
  void Linking.openSettings();
}
