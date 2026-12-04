/**
 * The data meter behind Settings › Data usage.
 *
 * Measurement, in order of trust:
 *  1. Android's own counters for this app (TrafficStats via modules/epe-traffic):
 *     real bytes sent + received on Wi-Fi and mobile data. Each change of activity
 *     (radio starts, live video stops, app goes to the background…) and a 30 s
 *     tick while something is happening takes a reading; the bytes since the
 *     previous reading go to the activity that was running.
 *  2. Downloads count their own bytes exactly (from the downloader's progress).
 *  3. Without Android counters (iOS, Expo Go) the meter falls back to response
 *     sizes the app sees itself, and radio/live time × stream bitrate, which is
 *     marked "estimated" on screen and never used for saving figures.
 *
 * Nothing leaves the phone; the meter costs no network requests.
 */
import { AppState, type AppStateStatus } from "react-native";
import NetInfo from "@react-native-community/netinfo";
import { create } from "zustand";
import { appTotalBytes } from "../../../modules/epe-traffic";
import { readJson, writeJson } from "../../lib/storage";
import { addUsage, attribute, emptyUsage, normaliseUsage, type RatedCategory, type UsageCategory, type UsageState } from "./usage-core";
import { dataSaverOn } from "./saver";
import { isActive, useRadioStore } from "../radio/store";
import { LOW_DATA_KBPS, STREAM_KBPS } from "../radio/stations";

const FILE = "data-usage.v1";
const TICK_MS = 30_000;
const SAVE_DELAY_MS = 8_000;

type UsageStore = { usage: UsageState; measured: boolean; reset: () => void };

export const useDataUsage = create<UsageStore>((set) => ({
  usage: emptyUsage(),
  measured: false,
  reset: () => {
    lastTotal = appTotalBytes();
    lastAt = Date.now();
    pendingDownloadBytes = 0;
    set({ usage: emptyUsage() });
    schedulePersist(true);
  },
}));

let started = false;
let lastTotal: number | null = null;
let lastAt = Date.now();
let pendingDownloadBytes = 0;
let foreground = AppState.currentState === "active";
let cellular = false;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let tickTimer: ReturnType<typeof setInterval> | undefined;
const activity = { radio: false, live: false, downloads: 0 };
/** Stream bitrates (kbit/s) used only for the iOS/Expo Go estimate fallback. */
const estimateKbps = { radio: 0, live: 0 };

function update(mutator: (usage: UsageState) => UsageState) {
  useDataUsage.setState((state) => ({ usage: mutator(state.usage) }));
  schedulePersist(false);
}

function schedulePersist(now: boolean) {
  if (saveTimer) clearTimeout(saveTimer);
  const save = () => {
    saveTimer = undefined;
    void writeJson(FILE, useDataUsage.getState().usage);
  };
  if (now) save();
  else saveTimer = setTimeout(save, SAVE_DELAY_MS);
}

function currentRated(): RatedCategory | null {
  if (activity.live) return "live";
  if (activity.radio) return "radio";
  if (foreground) return "news";
  return null;
}

/** Takes a reading now and books the bytes since the last one. */
export function sample(): void {
  const now = Date.now();
  const seconds = Math.max(0, (now - lastAt) / 1000);
  lastAt = now;
  const total = appTotalBytes();
  const rated = currentRated();
  const mode = dataSaverOn() ? "saver" : "normal";
  if (total !== null && lastTotal !== null && total >= lastTotal) {
    const parts = attribute(total - lastTotal, pendingDownloadBytes, { live: activity.live, radio: activity.radio, foreground });
    lastTotal = total;
    pendingDownloadBytes = 0;
    // Seconds of a "rated" activity are booked even with zero bytes (e.g. offline reading).
    if (!parts.some((part) => part.category === rated) && rated && seconds) parts.push({ category: rated, bytes: 0 });
    update((usage) => parts.reduce((state, part) => addUsage(state, {
      category: part.category,
      bytes: part.bytes,
      at: now,
      cellular,
      rate: part.category === rated && !activity.downloads ? { mode, seconds } : undefined,
    }), usage));
    return;
  }
  lastTotal = total; // first reading, counter reset after a reboot, or unsupported
  if (pendingDownloadBytes) {
    const bytes = pendingDownloadBytes;
    pendingDownloadBytes = 0;
    update((usage) => addUsage(usage, { category: "downloads", bytes, at: now, cellular }));
  }
  if (total === null && (rated === "radio" || rated === "live") && seconds) {
    const kbps = estimateKbps[rated];
    if (kbps > 0) update((usage) => addUsage(usage, { category: rated, bytes: (kbps * 1000 * seconds) / 8, at: now, cellular, estimated: true }));
  }
}

/** Response bytes seen by the app; only used when Android counters are unavailable. */
export function noteResponseBytes(bytes: number): void {
  if (appTotalBytes() !== null || !Number.isFinite(bytes) || bytes <= 0) return;
  const category: UsageCategory = foreground ? "news" : "other";
  update((usage) => addUsage(usage, { category, bytes, at: Date.now(), cellular, estimated: false }));
}

export function noteDownloadBytes(bytes: number): void {
  if (Number.isFinite(bytes) && bytes > 0) pendingDownloadBytes += bytes;
}

function syncTick() {
  const busy = foreground || activity.radio || activity.live || activity.downloads > 0;
  if (busy && !tickTimer) tickTimer = setInterval(sample, TICK_MS);
  if (!busy && tickTimer) {
    clearInterval(tickTimer);
    tickTimer = undefined;
  }
}

export function setRadioActive(active: boolean, kbps = 0): void {
  if (activity.radio === active && estimateKbps.radio === kbps) return;
  sample();
  activity.radio = active;
  estimateKbps.radio = kbps;
  syncTick();
}

export function setLiveActive(active: boolean, kbps = 0): void {
  if (activity.live === active) return;
  sample();
  activity.live = active;
  estimateKbps.live = kbps;
  syncTick();
}

export function setDownloadActive(delta: 1 | -1): void {
  sample();
  activity.downloads = Math.max(0, activity.downloads + delta);
  syncTick();
}

/** Starts the meter once (root layout). Safe to call repeatedly. */
export async function startDataMeter(): Promise<void> {
  if (started) return;
  started = true;
  const saved = await readJson<unknown>(FILE, null);
  useDataUsage.setState({ usage: normaliseUsage(saved), measured: appTotalBytes() !== null });
  lastTotal = appTotalBytes();
  lastAt = Date.now();
  NetInfo.addEventListener((state) => {
    if ((state.type === "cellular") !== cellular) {
      sample();
      cellular = state.type === "cellular";
    }
  });
  AppState.addEventListener("change", (status: AppStateStatus) => {
    const active = status === "active";
    if (active === foreground) return;
    sample();
    foreground = active;
    syncTick();
    if (!active) schedulePersist(true);
  });
  const radioNow = () => {
    const radio = useRadioStore.getState();
    setRadioActive(isActive(radio.status), radio.lowData ? LOW_DATA_KBPS : STREAM_KBPS[radio.stationId]);
  };
  useRadioStore.subscribe(radioNow);
  radioNow();
  syncTick();
}
