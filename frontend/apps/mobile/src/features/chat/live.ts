/**
 * Private realtime topics for chats: "chat:<id>" (members only) and
 * "chat-user:<my id>" (my inbox nudges). Payloads carry ids only; screens
 * re-read through the chat_* functions. Clients also broadcast typing on the
 * chat topic. Realtime is best effort: screens resync on foreground and on a
 * light timer.
 */
import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { supabase } from "../../lib/supabase";

type Channel = ReturnType<ReturnType<typeof supabase>["channel"]>;
type Handler = (event: string, payload: Record<string, unknown>) => void;

export function useChatTopic(topic: string | null, events: readonly string[], onEvent: Handler, fallbackMs = 30_000): (event: string, payload: Record<string, unknown>) => void {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const channelRef = useRef<Channel | null>(null);
  const eventKey = events.join(",");

  useEffect(() => {
    if (!topic) return;
    let stopped = false;
    let connectedOnce = false;
    const fire = (event: string, payload: Record<string, unknown> = {}) => { if (!stopped) handler.current(event, payload); };
    void (async () => {
      try {
        const db = supabase();
        await db.realtime.setAuth();
        if (stopped) return;
        const channel = db.channel(topic, { config: { private: true, broadcast: { self: false } } });
        for (const event of eventKey.split(",").filter(Boolean)) {
          channel.on("broadcast", { event }, (message) => fire(event, (message.payload ?? {}) as Record<string, unknown>));
        }
        channel.subscribe((status) => {
          if (status === "SUBSCRIBED") { if (connectedOnce) fire("resync"); connectedOnce = true; }
        });
        channelRef.current = channel;
      } catch {
        channelRef.current = null;
      }
    })();
    const timer = setInterval(() => { if (AppState.currentState === "active") fire("resync"); }, fallbackMs);
    const appState = AppState.addEventListener("change", (state) => { if (state === "active") fire("resync"); });
    return () => {
      stopped = true;
      clearInterval(timer);
      appState.remove();
      const channel = channelRef.current;
      channelRef.current = null;
      if (channel) void supabase().removeChannel(channel);
    };
  }, [eventKey, fallbackMs, topic]);

  return useCallback((event: string, payload: Record<string, unknown>) => {
    const channel = channelRef.current;
    if (channel) void channel.send({ type: "broadcast", event, payload }).catch(() => undefined);
  }, []);
}
