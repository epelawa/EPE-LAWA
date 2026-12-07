import { useEffect } from "react";
import { AppState } from "react-native";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "../../lib/supabase";

/** Query key of the "Sponsored" carousel (business_ad_carousel). */
export const SPONSORED_QUERY_KEY = ["sponsored", "businesses"] as const;
const ADS_TOPIC = "public-ads";

/**
 * Ads added, paused or removed on the Ads desk appear or disappear at once:
 * the database sends a public "changed" nudge on the public-ads topic and the
 * carousel re-reads. One shared, reference-counted subscription for the app
 * (supabase().channel(topic) hands every caller the same channel).
 */
let subscribers = 0;
let teardown: (() => void) | null = null;

function retainAdsChannel(client: QueryClient): () => void {
  subscribers += 1;
  if (subscribers === 1) {
    let channel: ReturnType<ReturnType<typeof supabase>["channel"]> | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let connectedOnce = false;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void client.invalidateQueries({ queryKey: SPONSORED_QUERY_KEY }), 400);
    };
    try {
      channel = supabase()
        .channel(ADS_TOPIC)
        .on("broadcast", { event: "changed" }, refresh)
        .subscribe((status) => {
          if (status !== "SUBSCRIBED") return;
          // A reconnect may have missed changes.
          if (connectedOnce) refresh();
          connectedOnce = true;
        });
    } catch {
      channel = null;
    }
    const appState = AppState.addEventListener("change", (status) => {
      if (status === "active") refresh();
    });
    teardown = () => {
      if (timer) clearTimeout(timer);
      appState.remove();
      if (channel) void supabase().removeChannel(channel);
    };
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    subscribers = Math.max(0, subscribers - 1);
    if (subscribers === 0) {
      teardown?.();
      teardown = null;
    }
  };
}

export function useAdsLive(): void {
  const client = useQueryClient();
  useEffect(() => retainAdsChannel(client), [client]);
}
