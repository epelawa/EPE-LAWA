/**
 * One calm connection status for the whole app, built on the query client's
 * online manager (NetInfo).
 *
 * A weak signal makes NetInfo flip between online and offline every few seconds;
 * acting on every flip made the chat swap between "offline", "Connecting…" and
 * "Couldn't load" in a loop. Here:
 *
 * - "offline" only after the phone has stayed offline for OFFLINE_AFTER_MS;
 * - coming back goes through "connecting" and only becomes "online" once the
 *   connection has held for ONLINE_AFTER_MS;
 * - `reconnectedAt` changes once per real reconnection, so screens catch up once
 *   instead of on every flicker.
 */
import { useSyncExternalStore } from "react";
import { onlineManager } from "@tanstack/react-query";

export type ConnectionStatus = "online" | "connecting" | "offline";

const OFFLINE_AFTER_MS = 1_200;
const ONLINE_AFTER_MS = 1_500;

type Snapshot = { status: ConnectionStatus; reconnectedAt: number };

let snapshot: Snapshot = { status: onlineManager.isOnline() ? "online" : "offline", reconnectedAt: 0 };
let timer: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<Snapshot>): void {
  const merged = { ...snapshot, ...next };
  if (merged.status === snapshot.status && merged.reconnectedAt === snapshot.reconnectedAt) return;
  snapshot = merged;
  for (const listener of listeners) listener();
}

function settle(rawOnline: boolean): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (rawOnline) {
    if (snapshot.status === "online") return;
    // Back from offline: say "Connecting…" until the connection has held for a moment.
    if (snapshot.status === "offline") set({ status: "connecting" });
    timer = setTimeout(() => {
      timer = null;
      if (onlineManager.isOnline()) set({ status: "online", reconnectedAt: Date.now() });
    }, ONLINE_AFTER_MS);
  } else {
    // A drop while connecting goes straight back to offline; from online it waits a moment.
    if (snapshot.status === "connecting") { set({ status: "offline" }); return; }
    if (snapshot.status === "offline") return;
    timer = setTimeout(() => {
      timer = null;
      if (!onlineManager.isOnline()) set({ status: "offline" });
    }, OFFLINE_AFTER_MS);
  }
}

onlineManager.subscribe((online) => settle(online));

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function connectionSnapshot(): Snapshot {
  return snapshot;
}

/** "online" | "connecting" | "offline", without the flicker of a weak signal. */
export function useConnection(): ConnectionStatus {
  return useSyncExternalStore(subscribe, () => snapshot.status, () => "online");
}

/** Changes once per real reconnection (0 until the first one). */
export function useReconnectedAt(): number {
  return useSyncExternalStore(subscribe, () => snapshot.reconnectedAt, () => 0);
}

/** Calls `listener` once each time the phone is properly back online. */
export function onReconnect(listener: () => void): () => void {
  let seen = snapshot.reconnectedAt;
  return subscribe(() => {
    if (snapshot.reconnectedAt !== seen) {
      seen = snapshot.reconnectedAt;
      listener();
    }
  });
}
