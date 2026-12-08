/**
 * One switch that closes every open sheet, dialog and card at once. Used when
 * sign-in succeeds (Google / Apple), so no sign-in or sign-up card is left on
 * screen behind the Home screen.
 */
import { useEffect, useRef } from "react";

type Listener = () => void;
const listeners = new Set<Listener>();

export function closeAllOverlays(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // One broken sheet never keeps the others open.
    }
  }
}

export function onCloseAllOverlays(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** For sheets and modals: closes this one when `closeAllOverlays()` runs. */
export function useCloseWithOverlays(open: boolean, close: () => void): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    return onCloseAllOverlays(() => latest.current());
  }, [open]);
}
