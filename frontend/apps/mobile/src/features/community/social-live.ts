/**
 * Private realtime for messages. The database only lets a member join
 * "dm:<conversation>" when they are a participant and "dm-user:<their id>" for
 * themselves (policy epe_dm_private_receive), and payloads carry ids only: the
 * screen re-reads rows through RLS. Realtime is best effort; every screen also
 * refreshes when the app returns to the foreground and on a light timer.
 */
import { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { supabase } from "../../lib/supabase";

type Channel = ReturnType<ReturnType<typeof supabase>["channel"]>;
type Handler = (event: string, payload: Record<string, unknown>) => void;

export function usePrivateTopic(topic: string | null, events: readonly string[], onEvent: Handler, fallbackMs = 30_000): void {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const eventKey = events.join(",");

  useEffect(() => {
    if (!topic) return;
    let stopped = false;
    let channel: Channel | null = null;
    let connectedOnce = false;
    const fire = (event: string, payload: Record<string, unknown> = {}) => { if (!stopped) handler.current(event, payload); };
    void (async () => {
      try {
        const db = supabase();
        await db.realtime.setAuth();
        if (stopped) return;
        channel = db.channel(topic, { config: { private: true } });
        for (const event of eventKey.split(",").filter(Boolean)) {
          channel.on("broadcast", { event }, (message) => fire(event, (message.payload ?? {}) as Record<string, unknown>));
        }
        channel.subscribe((status) => {
          // After a reconnect, catch up once (broadcasts are not replayed).
          if (status === "SUBSCRIBED") { if (connectedOnce) fire("resync"); connectedOnce = true; }
        });
      } catch {
        channel = null;
      }
    })();
    const timer = setInterval(() => { if (AppState.currentState === "active") fire("resync"); }, fallbackMs);
    const appState = AppState.addEventListener("change", (state) => { if (state === "active") fire("resync"); });
    return () => {
      stopped = true;
      clearInterval(timer);
      appState.remove();
      if (channel) void supabase().removeChannel(channel);
    };
  }, [eventKey, fallbackMs, topic]);
}
