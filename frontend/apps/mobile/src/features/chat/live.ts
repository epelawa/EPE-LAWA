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

/**
 * One channel per topic for the whole app (supabase().channel(topic) hands every
 * caller the same channel), shared by reference count: the chat inbox, an open
 * chat and the notification bell can all listen on "chat-user:<me>" and only the
 * last one to stop listening removes the channel.
 */
type Entry = { channel: Channel | null; refs: number; handlers: Set<Handler> };
const registry = new Map<string, Entry>();

function retainTopic(topic: string, handler: Handler): () => void {
  let entry = registry.get(topic);
  if (!entry) {
    const created: Entry = { channel: null, refs: 0, handlers: new Set() };
    entry = created;
    registry.set(topic, created);
    let connectedOnce = false;
    const fire: Handler = (event, payload) => { for (const h of [...created.handlers]) h(event, payload); };
    void (async () => {
      try {
        const db = supabase();
        await db.realtime.setAuth();
        if (registry.get(topic) !== created) return;
        const channel = db.channel(topic, { config: { private: true, broadcast: { self: false } } });
        channel.on("broadcast", { event: "*" }, (message) => fire(String(message.event ?? ""), (message.payload ?? {}) as Record<string, unknown>));
        channel.subscribe((status) => {
          if (status === "SUBSCRIBED") { if (connectedOnce) fire("resync", {}); connectedOnce = true; }
        });
        created.channel = channel;
      } catch {
        created.channel = null;
      }
    })();
  }
  const current = entry;
  current.refs += 1;
  current.handlers.add(handler);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    current.handlers.delete(handler);
    current.refs = Math.max(0, current.refs - 1);
    if (current.refs === 0 && registry.get(topic) === current) {
      registry.delete(topic);
      if (current.channel) void supabase().removeChannel(current.channel);
    }
  };
}

export function useChatTopic(topic: string | null, events: readonly string[], onEvent: Handler, fallbackMs = 30_000): (event: string, payload: Record<string, unknown>) => void {
  const handler = useRef(onEvent);
  handler.current = onEvent;
  const eventKey = events.join(",");

  useEffect(() => {
    if (!topic) return;
    let stopped = false;
    const wanted = new Set(eventKey.split(",").filter(Boolean));
    const fire = (event: string, payload: Record<string, unknown> = {}) => { if (!stopped) handler.current(event, payload); };
    const release = retainTopic(topic, (event, payload) => { if (event === "resync" || wanted.has(event)) fire(event, payload); });
    const timer = setInterval(() => { if (AppState.currentState === "active") fire("resync"); }, fallbackMs);
    const appState = AppState.addEventListener("change", (state) => { if (state === "active") fire("resync"); });
    return () => {
      stopped = true;
      clearInterval(timer);
      appState.remove();
      release();
    };
  }, [eventKey, fallbackMs, topic]);

  return useCallback((event: string, payload: Record<string, unknown>) => {
    const channel = topic ? registry.get(topic)?.channel : null;
    if (channel) void channel.send({ type: "broadcast", event, payload }).catch(() => undefined);
  }, [topic]);
}
