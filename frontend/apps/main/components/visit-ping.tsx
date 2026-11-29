"use client";

import { useEffect } from "react";
import { viewerKey } from "../lib/visitor-key";

const COUNTED_SESSION = "epe-lawa:visit-counted";

/**
 * Records one visit per browser per UTC day through the `record_site_visit`
 * RPC, at most once per browser session. This is a real signal, not a
 * fabricated number: when the database is unreachable the counter simply does
 * not move.
 */
export default function VisitPing() {
  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(COUNTED_SESSION)) return;
      window.sessionStorage.setItem(COUNTED_SESSION, "1");
    } catch {
      // Storage blocked; the daily dedupe in the database still holds.
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch("/api/analytics/visit", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ viewerKey: viewerKey() }),
        signal: controller.signal,
        keepalive: true,
      }).catch(() => {
        // A failed counter write must never interrupt browsing.
      });
    }, 1200);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, []);
  return null;
}
