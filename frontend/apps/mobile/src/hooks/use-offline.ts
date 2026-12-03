import { useSyncExternalStore } from "react";
import { onlineManager } from "@tanstack/react-query";

/** True while the device has no usable connection (NetInfo-backed via the query client's online manager). */
export function useOffline(): boolean {
  return !useSyncExternalStore(
    (callback) => onlineManager.subscribe(callback),
    () => onlineManager.isOnline(),
    () => true,
  );
}
