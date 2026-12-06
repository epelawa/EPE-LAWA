"use client";

/**
 * One shared poll of /api/live/home for every component on the page (the
 * "Just in" note and the breaking-news strip used to poll separately). It asks
 * once a minute and only while the tab is visible; the response is cached on
 * the CDN, so a page left open costs almost nothing.
 */
export type LiveHomePayload = {
  at?: number;
  breaking?: { state?: string; items?: unknown[] };
  latest?: { state?: string; items?: { slug: string; publishedAt: string | null }[] };
};

type Listener = (payload: LiveHomePayload) => void;

const POLL_MS = 60_000;
const FIRST_POLL_MS = 15_000;
const listeners = new Set<Listener>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function poll() {
  timer = null;
  if (document.visibilityState === "visible") {
    try {
      const response = await fetch("/api/live/home");
      if (response.ok) {
        const payload = (await response.json()) as LiveHomePayload;
        for (const listener of [...listeners]) listener(payload);
      }
    } catch { /* best effort; the page still works without live updates */ }
  }
  schedule(POLL_MS);
}

function schedule(delay: number) {
  if (timer || listeners.size === 0) return;
  timer = setTimeout(() => void poll(), delay);
}

function onVisible() {
  if (document.visibilityState !== "visible" || listeners.size === 0) return;
  if (timer) clearTimeout(timer);
  timer = null;
  void poll();
}

export function subscribeLiveHome(listener: Listener): () => void {
  listeners.add(listener);
  if (listeners.size === 1) document.addEventListener("visibilitychange", onVisible);
  schedule(FIRST_POLL_MS);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      document.removeEventListener("visibilitychange", onVisible);
      if (timer) clearTimeout(timer);
      timer = null;
    }
  };
}
