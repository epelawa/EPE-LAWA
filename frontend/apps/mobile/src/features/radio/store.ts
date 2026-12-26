/**
 * Global radio player state for the mobile app.
 *
 * Mirrors the public website's radio store (frontend/apps/main/lib/radio-store.ts):
 * one listening session for the whole app, a single lazily-created native player,
 * and the same playback status machine ("idle" | "connecting" | "playing" |
 * "paused" | "slow" | "error" | "offline"). Only events belonging to the current
 * attempt may change state, so a stale error from a stream we already left can
 * never overwrite the current one.
 *
 * Native specifics:
 * - `shouldPlayInBackground` + lock-screen controls keep audio playing with the
 *   app backgrounded (Android media notification included).
 * - Pausing is "soft" for PAUSE_GRACE_MS: the player and its Android media
 *   notification / lock-screen / status-bar media chip stay, so the listener
 *   can resume from them (or a headset button). After the grace period the
 *   native player is released so a paused live stream stops buffering and
 *   stops burning mobile data. Every Play rejoins at the live edge.
 * - Stopping is instant: the player is paused and muted *before* it is
 *   released, because Android finishes playing its audio buffer while a
 *   released player winds down (that was the "Stop takes a while" delay).
 * - A sleep timer stops playback after 15–90 minutes; the last station is
 *   remembered between launches.
 */

import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import NetInfo from "@react-native-community/netinfo";
import { create } from "zustand";
import { STATIONS, lowDataUrl, stationById, stationLabel, type RadioStation, type StationId } from "./stations";
import { RADIO_LOW_DATA_BASE } from "../../lib/config";
import { dataSaverOn } from "../data/saver";
import { readJson, writeJson } from "../../lib/storage";

export type PlaybackStatus = "idle" | "connecting" | "playing" | "paused" | "slow" | "error" | "offline";

export type RadioSnapshot = {
  stationId: StationId;
  status: PlaybackStatus;
  /** True once the listener has pressed Play in this app session; gates the mini-player. */
  started: boolean;
  /** The listener closed the mini-player (which also stops playback). Reset by the next Play. */
  miniHidden: boolean;
  /** When the sleep timer will stop playback (ms epoch), or null. */
  sleepAt: number | null;
  /** The current session plays the low-data relay stream. */
  lowData: boolean;
};

type RadioStore = RadioSnapshot & {
  play: () => Promise<void>;
  pause: () => void;
  /** Stop listening and close the mini-player. */
  stop: () => void;
  toggle: () => void;
  /** Stop automatically after `minutes`; 0 cancels. */
  setSleepTimer: (minutes: number) => void;
  /** Restore the last station picked on this phone. */
  restore: () => Promise<void>;
  selectStation: (id: StationId) => void;
  hideMiniPlayer: () => void;
};

const SLOW_AFTER_MS = 8000;
/** Remote artwork for the lock-screen notification. */
const BRAND_ARTWORK_URL = "https://epelawa.com/brand-logo.webp";

/** Other audio (downloaded past shows) registers here so it stops before the radio starts. */
export const radioHooks: { beforePlay: () => void } = { beforePlay: () => undefined };

export const useRadioStore = create<RadioStore>((set, get) => ({
  stationId: "lagos",
  status: "idle",
  started: false,
  miniHidden: false,
  sleepAt: null,
  lowData: false,

  play: async () => {
    const net = await NetInfo.fetch();
    if (!net.isConnected) {
      set({ status: "offline" });
      return;
    }
    attempt += 1;
    const id = attempt;
    const station = stationById(get().stationId);
    radioHooks.beforePlay();
    set({ status: "connecting", started: true, miniHidden: false });
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        interruptionMode: "doNotMix",
        shouldPlayInBackground: true,
      });
    } catch {
      // Audio mode is a preference; playback can still proceed without it.
    }
    clearReleaseTimer();
    try {
      const player = ensurePlayer(set, get);
      // Data Saver: our 32 kbit/s relay when this build has one (see infra/radio-relay).
      const low = dataSaverOn() ? lowDataUrl(station, RADIO_LOW_DATA_BASE) : null;
      set({ lowData: Boolean(low) });
      player.replace({ uri: low ?? station.streamUrl });
      activateLockScreen(player, station);
      armSlowTimer(id, set, get);
      player.play();
    } catch {
      if (attempt !== id) return;
      clearSlowTimer();
      releasePlayer();
      set({ status: "error" });
    }
  },

  pause: () => {
    attempt += 1;
    clearSlowTimer();
    if (player) {
      // Soft pause: keep the media notification so Play works from it.
      tearingDown = true;
      try {
        player.pause();
      } catch {
        releasePlayer();
      }
      tearingDown = false;
      // Events from this player stay current, so Play on the notification updates the app.
      boundAttempt = attempt;
      armReleaseTimer();
    } else {
      releasePlayer();
    }
    set({ status: get().started ? "paused" : "idle" });
  },

  stop: () => {
    attempt += 1;
    clearSlowTimer();
    clearReleaseTimer();
    releasePlayer();
    set({ status: get().started ? "paused" : "idle" });
    clearSleepTimer();
    set({ miniHidden: true, sleepAt: null });
  },

  setSleepTimer: (minutes) => {
    clearSleepTimer();
    if (!minutes || minutes <= 0) {
      set({ sleepAt: null });
      return;
    }
    const at = Date.now() + minutes * 60_000;
    sleepTimer = setTimeout(() => {
      sleepTimer = undefined;
      if (isActive(get().status)) get().pause();
      set({ sleepAt: null });
    }, minutes * 60_000);
    set({ sleepAt: at });
  },

  restore: async () => {
    const saved = await readJson<{ stationId?: string }>(PREFS_FILE, {});
    const known = STATIONS.some((station) => station.id === saved.stationId);
    if (known && !get().started) set({ stationId: saved.stationId as StationId });
  },

  toggle: () => {
    if (isActive(get().status)) get().pause();
    else void get().play();
  },

  selectStation: (id) => {
    if (!STATIONS.some((station) => station.id === id) || id === get().stationId) return;
    const wasActive = isActive(get().status);
    attempt += 1;
    clearSlowTimer();
    releasePlayer();
    set({ stationId: id, status: get().started ? "paused" : "idle" });
    void writeJson(PREFS_FILE, { stationId: id });
    // Switching while listening carries straight on with the new station.
    if (wasActive) void get().play();
  },

  hideMiniPlayer: () => get().stop(),
}));

export function isActive(status: PlaybackStatus): boolean {
  return status === "playing" || status === "connecting" || status === "slow";
}

export function currentStation(snapshot: RadioSnapshot): RadioStation {
  return stationById(snapshot.stationId);
}

/** Human status line; also announced to screen readers through a polite live region. */
export function statusMessage(snapshot: RadioSnapshot): string {
  const station = stationById(snapshot.stationId);
  const label = stationLabel(station);
  switch (snapshot.status) {
    case "connecting":
      return `Connecting to ${label}…`;
    case "slow":
      return "Still connecting. The station is slow to respond…";
    case "playing":
      return `Playing ${label}`;
    case "paused":
      return `Paused. Press Play to rejoin ${label} live.`;
    case "error":
      return `${label} is not responding right now. Try again in a moment.`;
    case "offline":
      return "Your device appears to be offline. Reconnect, then press Play.";
    default:
      return `Ready. Press Play to listen to ${label}.`;
  }
}

// --- Native player plumbing (module-private) ---------------------------------

const PREFS_FILE = "radio.v1";
let player: AudioPlayer | null = null;
let sleepTimer: ReturnType<typeof setTimeout> | undefined;

function clearSleepTimer() {
  if (sleepTimer !== undefined) clearTimeout(sleepTimer);
  sleepTimer = undefined;
}
let attempt = 0;
let slowTimer: ReturnType<typeof setTimeout> | undefined;
/** Binds status updates to one play attempt; stale events are ignored. */
let boundAttempt = 0;
/** Set while our own pause() is tearing playback down, so the native "stopped"
 *  event cannot be mistaken for an interruption. */
let tearingDown = false;

type SetFn = (patch: Partial<RadioSnapshot>) => void;
type GetFn = () => RadioStore;

function setStore(set: SetFn, patch: Partial<RadioSnapshot>) {
  set(patch);
}

function ensurePlayer(set: SetFn, get: GetFn): AudioPlayer {
  if (player) return player;
  const created = createAudioPlayer(null);
  created.addListener("playbackStatusUpdate", (status) => {
    if (tearingDown || boundAttempt !== attempt) return;
    const snapshot = get();
    if (status.error) {
      if (!isActive(snapshot.status)) return;
      clearSlowTimer();
      releasePlayer();
      setStore(set, { status: "error" });
      return;
    }
    if (status.playing) {
      clearSlowTimer();
      clearReleaseTimer();
      setStore(set, { status: "playing" });
      return;
    }
    if (status.isBuffering) {
      if (snapshot.status === "connecting" || snapshot.status === "slow") return;
      if (snapshot.status !== "playing") return;
      setStore(set, { status: "connecting" });
      armSlowTimer(boundAttempt, set, get);
      return;
    }
    // Not playing and not buffering while we believed we were playing: the
    // system paused us (audio focus loss, headphones unplugged, another app).
    // Paused from the notification / lock screen / headset: keep the session
    // for the grace period so Play there resumes, then stop downloading.
    if (snapshot.status === "playing") {
      setStore(set, { status: "paused" });
      armReleaseTimer();
    }
  });
  player = created;
  return created;
}

function activateLockScreen(target: AudioPlayer, station: RadioStation) {
  try {
    target.setActiveForLockScreen(
      true,
      { title: stationLabel(station), artist: "EPE LAWA Radio", artworkUrl: BRAND_ARTWORK_URL },
      // Live radio: no seek bar, no skip buttons — only play/pause.
      { isLiveStream: true, showSeekForward: false, showSeekBackward: false, showNextTrack: false, showPreviousTrack: false },
    );
  } catch {
    // Lock-screen controls are optional; playback is unaffected without them.
  }
}

/** Stop downloading a live stream: a paused live stream that keeps buffering wastes data. */
function releasePlayer() {
  tearingDown = true;
  const current = player;
  player = null;
  if (!current) {
    tearingDown = false;
    return;
  }
  // Silence first: remove() releases asynchronously and Android would keep
  // playing what it had already buffered for a second or two.
  try {
    current.muted = true;
    current.pause();
  } catch {
    // Already stopped.
  }
  try {
    current.clearLockScreenControls();
  } catch {
    // Already cleared or never activated.
  }
  try {
    current.remove();
  } catch {
    // remove() is idempotent for our purposes.
  }
  tearingDown = false;
}

/** How long a paused session keeps its media notification before releasing. */
const PAUSE_GRACE_MS = 5 * 60_000;
let releaseTimer: ReturnType<typeof setTimeout> | undefined;

function clearReleaseTimer() {
  if (releaseTimer !== undefined) clearTimeout(releaseTimer);
  releaseTimer = undefined;
}

/** A paused live stream that keeps buffering wastes data: release after the grace period. */
function armReleaseTimer() {
  clearReleaseTimer();
  releaseTimer = setTimeout(() => {
    releaseTimer = undefined;
    const status = useRadioStore.getState().status;
    if (!isActive(status)) releasePlayer();
  }, PAUSE_GRACE_MS);
}

function clearSlowTimer() {
  if (slowTimer !== undefined) clearTimeout(slowTimer);
  slowTimer = undefined;
}

function armSlowTimer(id: number, set: SetFn, get: GetFn) {
  clearSlowTimer();
  boundAttempt = id;
  slowTimer = setTimeout(() => {
    if (attempt === id && get().status === "connecting") setStore(set, { status: "slow" });
  }, SLOW_AFTER_MS);
}

/** For tests only. */
export function __resetRadioForTests() {
  attempt = 0;
  boundAttempt = 0;
  tearingDown = false;
  clearSlowTimer();
  clearSleepTimer();
  clearReleaseTimer();
  releasePlayer();
  useRadioStore.setState({ stationId: "lagos", status: "idle", started: false, miniHidden: false, sleepAt: null });
}
