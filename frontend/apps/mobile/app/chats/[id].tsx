import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Animated, Easing, FlatList, KeyboardAvoidingView, Platform, Pressable, RefreshControl, StyleSheet, TextInput, View,
  type FocusEvent, type LayoutChangeEvent, type StyleProp, type ViewStyle,
} from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { onlineManager, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Sheet } from "../../src/components/ui/sheet";
import { goBack } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { confirmDialog, showDialog, showToast } from "../../src/components/ui/dialog";
import { useAuth } from "../../src/stores/auth";
import { useAuthGate } from "../../src/lib/auth-intent";
import { publicMediaUrl } from "../../src/lib/media";
import { haptic } from "../../src/lib/haptics";
import { AppError, errorCopy, errorMessage, isRetryable, toAppError } from "../../src/lib/errors";
import { useReduceMotion } from "../../src/lib/motion";
import { animateScroll } from "../../src/lib/smooth-scroll";
import { isAbort, withDeadline } from "../../src/lib/with-timeout";
import {
  chatErrorText, deleteMessage, fetchInbox, fetchInfo, fetchMessage, fetchPage, INBOX_KEY, markRead, PAGE, pin, previewOf, privacyGet, react, report,
  REPORT_REASONS, star, UNREAD_KEY, vote, type ChatContent, type ChatInfo, type InboxRow,
} from "../../src/features/chat/api";
import { editContent, forget, remember, resolveMessages, sendContent, type UiMessage } from "../../src/features/chat/engine";
import { ensureDevice, identityChangedAt } from "../../src/features/chat/crypto/e2ee";
import { uploadChatFile } from "../../src/features/chat/media";
import { useChatTopic } from "../../src/features/chat/live";
import { DEVICE_TIMEOUT_MS, LOAD_TIMEOUT_MS, loadWithRetry, logChatError, RETRY_DELAY_MS, SLOW_AFTER_MS, WATCHDOG_MS } from "../../src/features/chat/load";
import { peekSnapshot, readSnapshot, saveSnapshot } from "../../src/features/chat/snapshot";
import { usePresence, useNow } from "../../src/features/chat/hooks";
import { clock, dayLabel, lagosDay, lastSeen } from "../../src/features/chat/format";
import { ChatAvatar } from "../../src/features/chat/components/chat-avatar";
import { Composer, type Outgoing } from "../../src/features/chat/components/composer";
import {
  DocumentPart, ImagePart, LinkCard, LocationPart, MediaViewer, PollPart, RichText, VideoPart, VoicePart,
} from "../../src/features/chat/components/message-parts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const QUICK = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const EDIT_MINUTES = 15;

type Row = { kind: "day"; key: string; label: string } | { kind: "msg"; key: string; message: UiMessage };

function merge(current: UiMessage[], incoming: UiMessage[]): UiMessage[] {
  const map = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) map.set(m.id, m);
  return [...map.values()].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
}

/** One screen per chat: opening another chat never inherits this one's state or requests. */
export default function ChatRoute() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = typeof raw === "string" && UUID.test(raw) ? raw.toLowerCase() : "";
  return <ChatScreen key={id || "none"} id={id} />;
}

/** Heavy setup waits until the screen has opened, so the slide-in stays smooth. */
function afterOpen(work: () => void): () => void {
  if (typeof requestIdleCallback === "function") {
    const handle = requestIdleCallback(work, { timeout: 400 });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(work, 250);
  return () => clearTimeout(timer);
}

const subscribeOnline = (notify: () => void) => onlineManager.subscribe(() => notify());
const isOnline = () => onlineManager.isOnline();

type Queued = { localId: string; content: ChatContent; outgoing: Outgoing; reply: UiMessage | null };
type DeviceState = { id: number | null; approved: boolean; failed: unknown; busy: boolean };

function ChatScreen({ id }: { id: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const gate = useAuthGate();
  const reduce = useReduceMotion();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const now = useNow();
  const online = useSyncExternalStore(subscribeOnline, isOnline);
  // Seen before in this session: its messages are on screen from the first frame.
  const [initial] = useState(() => (id ? peekSnapshot(id) : null));
  const [messages, setMessages] = useState<UiMessage[]>(() => initial?.messages ?? []);
  const [pending, setPending] = useState<UiMessage[]>([]);
  /** Something real is on screen (cached or fresh): the skeleton never comes back. */
  const [loaded, setLoaded] = useState(() => Boolean(initial?.messages.length));
  const [loadError, setLoadError] = useState<unknown>(null);
  /** Showing cached messages, and the latest refresh did not get through. */
  const [stale, setStale] = useState(false);
  /** An attempt has been running a while: show "Connecting…". */
  const [slow, setSlow] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [deviceAttempt, setDeviceAttempt] = useState(0);
  const [snapshotInfo, setSnapshotInfo] = useState<ChatInfo | null>(() => initial?.info ?? null);
  const [hasOlder, setHasOlder] = useState(true);
  const [device, setDevice] = useState<DeviceState>({ id: null, approved: true, failed: null, busy: false });
  const [replyTo, setReplyTo] = useState<UiMessage | null>(null);
  const [editing, setEditing] = useState<UiMessage | null>(null);
  const [viewer, setViewer] = useState<{ uri: string; video: boolean } | null>(null);
  const [typing, setTyping] = useState<Record<string, { name: string; at: number }>>({});
  const [forwarding, setForwarding] = useState<UiMessage | null>(null);
  const [searching, setSearching] = useState(false);
  const [needle, setNeedle] = useState("");
  const [pinIndex, setPinIndex] = useState(0);
  const [headerHeight, setHeaderHeight] = useState(0);
  const list = useRef<FlatList<Row>>(null);
  const loadingOlder = useRef(false);
  const fade = useRef(new Animated.Value(loaded ? 1 : 0)).current;

  useEffect(() => { if (!userId) gate(`/chats/${id}`); }, [gate, id, userId]);
  usePresence(Boolean(userId && id));

  const info = useQuery({
    queryKey: ["chat", "info", id],
    queryFn: ({ signal }) => withDeadline(fetchInfo(id, signal), LOAD_TIMEOUT_MS, "chat_info", signal),
    enabled: Boolean(id && userId),
    staleTime: 20_000,
    // The phone's own "offline" guess is often wrong on a weak signal; a paused
    // request here used to leave the chat on its skeleton for good. Always try.
    networkMode: "always",
    retry: (count, error) => count < 1 && isRetryable(error),
    retryDelay: RETRY_DELAY_MS,
  });
  const privacy = useQuery({ queryKey: ["chat", "privacy"], queryFn: privacyGet, enabled: Boolean(userId), staleTime: 300_000 });
  // `null` from the server means "not available"; only `undefined` (not here yet) falls back to the cached copy.
  const chat = info.data !== undefined ? info.data : snapshotInfo;

  // Refs: callbacks started earlier always see the latest chat, device and user.
  const alive = useRef(true);
  const chatRef = useRef(chat);
  const liveInfoRef = useRef(info.data ?? null);
  const deviceRef = useRef(device);
  const userRef = useRef(userId);
  const loadedRef = useRef(loaded);
  const fetchedRef = useRef(false);
  const staleRef = useRef(stale);
  chatRef.current = chat;
  liveInfoRef.current = info.data ?? null;
  deviceRef.current = device;
  userRef.current = userId;
  loadedRef.current = loaded;
  staleRef.current = stale;

  // Aborted when the screen goes away: older pages and single-message refreshes stop too.
  const screenSignal = useRef<AbortSignal | undefined>(undefined);
  useEffect(() => {
    alive.current = true;
    const leaving = new AbortController();
    screenSignal.current = leaving.signal;
    return () => {
      alive.current = false;
      leaving.abort();
    };
  }, []);

  useEffect(() => {
    if (info.error) logChatError("info", info.error, { chat: id, cached: loadedRef.current });
  }, [info.error, id]);

  // A chat opened before (in an earlier launch): show its last messages while the newest load.
  useEffect(() => {
    if (!id || initial) return;
    let live = true;
    void readSnapshot(id).then((snap) => {
      if (!live || !snap || fetchedRef.current) return;
      if (snap.info) setSnapshotInfo((current) => current ?? snap.info);
      if (snap.messages.length) {
        setMessages((current) => (current.length ? current : snap.messages));
        setLoaded(true);
      }
    });
    return () => { live = false; };
  }, [id, initial]);

  // E2EE: this phone needs approved keys before it can read or send. Started after the
  // screen opens, with a deadline; a failure shows Retry instead of an endless skeleton.
  useEffect(() => {
    if (!userId || !chat?.e2ee) return;
    let live = true;
    setDevice((d) => ({ ...d, failed: null, busy: d.id === null }));
    const cancel = afterOpen(() => {
      withDeadline(ensureDevice(userId), DEVICE_TIMEOUT_MS, "e2ee_device").then(
        ({ store, approved }) => { if (live) setDevice({ id: store.deviceId, approved, failed: null, busy: false }); },
        (error: unknown) => {
          if (!live) return;
          logChatError("device", error, { chat: id, e2ee: true, cached: loadedRef.current });
          setDevice((d) => ({ ...d, failed: error, busy: false }));
        },
      );
    });
    return () => { live = false; cancel(); };
  }, [userId, chat?.e2ee, deviceAttempt, id]);

  const controller = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const inFlight = useRef(false);
  const again = useRef(false);

  /**
   * The newest page. "open" and "refresh" retry once quietly; "live" (a new-message
   * nudge) doesn't, and never replaces what's on screen with an error.
   */
  const loadLatest = useCallback(async (mode: "open" | "refresh" | "live" = "live"): Promise<void> => {
    const c = chatRef.current;
    const uid = userRef.current;
    const dev = deviceRef.current;
    if (!c || !uid || !c.member) return;
    if (c.e2ee && dev.id === null) return;
    // A nudge while a load is running: run once more when it's done.
    if (mode === "live" && inFlight.current) { again.current = true; return; }
    controller.current?.abort();
    const mine = new AbortController();
    controller.current = mine;
    const my = ++generation.current;
    inFlight.current = true;
    const slowTimer = setTimeout(() => { if (generation.current === my && alive.current) setSlow(true); }, SLOW_AFTER_MS);
    try {
      const { rows, next } = await loadWithRetry(async (signal) => {
        const page = await fetchPage(c.id, c.e2ee ? dev.id : null, undefined, signal);
        return { rows: page, next: await resolveMessages(uid, c, page) };
      }, {
        signal: mine.signal,
        label: "chat_messages_page",
        retries: mode === "live" ? 0 : 1,
        onRetry: (error) => logChatError("page", error, { chat: c.id, e2ee: c.e2ee, attempt: 0, cached: loadedRef.current }),
      });
      if (generation.current !== my || !alive.current) return;
      const oldest = rows[rows.length - 1]?.created_at;
      setMessages((current) => merge(current.filter((m) => !oldest || m.created_at < oldest || next.some((n) => n.id === m.id)), next));
      if (!fetchedRef.current) setHasOlder(rows.length >= PAGE);
      fetchedRef.current = true;
      setLoaded(true);
      setLoadError(null);
      setStale(false);
    } catch (error) {
      if (isAbort(error) || generation.current !== my || !alive.current) return;
      logChatError("page", error, { chat: c.id, e2ee: c.e2ee, attempt: mode === "live" ? 0 : 1, cached: loadedRef.current });
      if (loadedRef.current) {
        setStale(true);
        if (mode === "refresh") showToast("Couldn't refresh. Check your connection.");
      } else if (mode !== "live") {
        setLoadError(error);
      }
    } finally {
      clearTimeout(slowTimer);
      if (generation.current === my) {
        inFlight.current = false;
        controller.current = null;
        if (alive.current) setSlow(false);
        if (again.current && alive.current) {
          again.current = false;
          setTimeout(() => void loadLatestRef.current("live"), 0);
        }
      }
    }
  }, []);
  const loadLatestRef = useRef(loadLatest);
  loadLatestRef.current = loadLatest;

  useEffect(() => { void loadLatest("open"); }, [chat?.id, chat?.member, device.id, attempt, loadLatest]);

  // Leaving the chat cancels whatever is still loading.
  useEffect(() => () => {
    generation.current += 1;
    controller.current?.abort();
  }, []);

  // Back online (or the app thinks so): catch up if we're behind.
  useEffect(() => onlineManager.subscribe((isOnline) => {
    if (isOnline && (staleRef.current || !loadedRef.current)) {
      setLoadError(null);
      void loadLatestRef.current("open");
    }
  }), []);

  // Whatever went wrong or never answered, a screen with nothing to show stops waiting.
  const settingUpKeys = Boolean(chat?.e2ee && device.busy);
  useEffect(() => {
    if (loaded || loadError) return;
    const timer = setTimeout(() => {
      if (loadedRef.current || !alive.current) return;
      const error = new AppError("timeout", "chat_open");
      logChatError("watchdog", error, { chat: id, e2ee: chatRef.current?.e2ee, cached: false });
      setLoadError(error);
    }, settingUpKeys ? DEVICE_TIMEOUT_MS + 5_000 : WATCHDOG_MS);
    return () => clearTimeout(timer);
  }, [loaded, loadError, attempt, settingUpKeys, id]);

  // Fresh messages are kept for the next visit (and the next launch).
  useEffect(() => {
    if (fetchedRef.current && id) saveSnapshot(id, liveInfoRef.current ?? chatRef.current, messages);
  }, [messages, id]);

  // Skeleton → messages: a short fade, never a pop.
  useEffect(() => {
    if (!loaded) return;
    Animated.timing(fade, { toValue: 1, duration: reduce ? 0 : 200, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
  }, [loaded, reduce, fade]);

  const retryLoad = () => {
    haptic.tap();
    setLoadError(null);
    setStale(false);
    if (info.isError || info.data === undefined) void info.refetch();
    if (device.failed) setDeviceAttempt((n) => n + 1);
    setAttempt((n) => n + 1);
  };

  const pullToRefresh = () => {
    setRefreshing(true);
    void Promise.allSettled([loadLatest("refresh"), info.refetch()]).finally(() => { if (alive.current) setRefreshing(false); });
  };

  const loadOlder = async () => {
    const c = chatRef.current;
    if (!hasOlder || loadingOlder.current || !messages.length || !c || !userId) return;
    loadingOlder.current = true;
    try {
      const signal = screenSignal.current;
      const rows = await withDeadline(fetchPage(id, c.e2ee ? deviceRef.current.id : null, messages[messages.length - 1]!.created_at, signal), LOAD_TIMEOUT_MS, "chat_messages_older", signal);
      const next = await resolveMessages(userId, c, rows);
      if (!alive.current) return;
      setMessages((current) => merge(current, next));
      setHasOlder(rows.length >= PAGE);
    } catch (error) {
      // Scrolling up again retries.
      logChatError("older", error, { chat: id, e2ee: c.e2ee, cached: true });
    } finally {
      loadingOlder.current = false;
    }
  };

  const refreshOne = useCallback(async (messageId: string) => {
    const c = chatRef.current;
    const uid = userRef.current;
    if (!c || !uid) return;
    const signal = screenSignal.current;
    const row = await withDeadline(fetchMessage(messageId, c.e2ee ? deviceRef.current.id : null, signal), LOAD_TIMEOUT_MS, "chat_message_get", signal).catch(() => undefined);
    if (!alive.current || row === undefined) return;
    if (!row) { setMessages((current) => current.filter((m) => m.id !== messageId)); return; }
    const [next] = await resolveMessages(uid, c, [row]).catch(() => []);
    if (next && alive.current) setMessages((current) => merge(current, [next]));
  }, []);

  // Mark read while the chat is open and new messages arrive.
  const newestOther = messages.find((m) => m.sender_id !== userId)?.id;
  useEffect(() => {
    if (!newestOther || !chat?.member) return;
    const timer = setTimeout(() => {
      void markRead(id).then(() => {
        void client.invalidateQueries({ queryKey: INBOX_KEY });
        void client.invalidateQueries({ queryKey: UNREAD_KEY });
      }).catch(() => undefined);
    }, 600);
    return () => clearTimeout(timer);
  }, [newestOther, chat?.member, id, client]);

  const sendSignal = useChatTopic(id && chat?.member ? `chat:${id}` : null, ["message", "edit", "delete", "reaction", "poll", "pins", "info", "read", "requests", "typing"], (event, payload) => {
    const messageId = typeof payload.message_id === "string" ? payload.message_id : null;
    if (event === "typing") {
      const who = typeof payload.user_id === "string" ? payload.user_id : null;
      if (who && who !== userId) setTyping((t) => ({ ...t, [who]: { name: String(payload.name ?? "Someone"), at: Date.now() } }));
      return;
    }
    if (event === "message" || event === "resync") void loadLatest("live");
    if (messageId && (event === "edit" || event === "reaction" || event === "poll" || event === "delete")) void refreshOne(messageId);
    if (event === "info" || event === "pins" || event === "read" || event === "requests" || event === "resync") void info.refetch();
  }, 30_000);

  const typingNames = Object.entries(typing).filter(([, v]) => now - v.at < 6000).map(([, v]) => v.name);
  useEffect(() => {
    if (!Object.keys(typing).length) return;
    const timer = setTimeout(() => setTyping((t) => Object.fromEntries(Object.entries(t).filter(([, v]) => Date.now() - v.at < 6000))), 6500);
    return () => clearTimeout(timer);
  }, [typing]);

  const me = chat?.members?.find((m) => m.user_id === userId);
  const myName = me?.display_name ?? "Someone";

  // Sending needs the chat's details (and, in encrypted chats, this phone's keys).
  // Until then a message waits here, shown as "sending", and goes out once ready.
  const ready = Boolean(info.data?.member && userId && (!info.data.e2ee || device.id !== null));
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const queued = useRef<Queued[]>([]);

  const deliver = async ({ localId, content, outgoing, reply }: Queued) => {
    const c = liveInfoRef.current;
    const uid = userRef.current;
    if (!c || !uid) return;
    try {
      if (outgoing.upload) content.media = await uploadChatFile(c.id, outgoing.upload, c.e2ee);
      const result = await sendContent(uid, c, content, { replyTo: reply?.id ?? null, mentions: outgoing.mentions });
      if (!alive.current) return;
      setPending((p) => p.filter((m) => m.localId !== localId));
      await refreshOne(result.id);
      void client.invalidateQueries({ queryKey: INBOX_KEY });
    } catch (error) {
      logChatError("send", error, { chat: c.id, e2ee: c.e2ee });
      if (!alive.current) return;
      const app = toAppError(error);
      setPending((p) => p.map((m) => (m.localId === localId ? { ...m, state: "failed", body: app.code ? chatErrorText(app.code) : errorMessage(error) } : m)));
      if (app.code === "device_pending") setDevice((d) => ({ ...d, approved: false }));
    }
  };

  useEffect(() => {
    if (!ready || !queued.current.length) return;
    const jobs = queued.current.splice(0);
    void (async () => { for (const job of jobs) await deliver(job); })();
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving before the chat was ready: say so rather than drop messages silently.
  useEffect(() => () => {
    if (queued.current.length) showToast("A message wasn't sent because the chat hadn't finished loading.");
  }, []);

  const send = async (outgoing: Outgoing) => {
    if (!userId) return;
    haptic.tap();
    if (editing) {
      const target = editing;
      const c = liveInfoRef.current;
      if (!c) { showToast("Still connecting. Try the edit again in a moment."); return; }
      setEditing(null);
      try {
        await editContent(userId, c, target.id, { ...(target.content ?? { t: "text" }), body: outgoing.content.body });
        void refreshOne(target.id);
      } catch (error) {
        logChatError("edit", error, { chat: id, e2ee: c.e2ee });
        showToast(errorMessage(error));
      }
      return;
    }
    const reply = replyTo;
    setReplyTo(null);
    const content: ChatContent = {
      ...outgoing.content,
      ...(reply ? { reply: { id: reply.id, preview: previewOf(reply.content).slice(0, 140), sender: reply.sender?.display_name ?? undefined } } : {}),
    };
    const localId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const placeholder: UiMessage = {
      id: localId, localId, conversation_id: id, sender_id: userId, sender_device: deviceRef.current.id, sender: null, as_org: false, kind: content.t, body: null, media: null, payload: null,
      reply_to: reply?.id ?? null, forwarded: false, mentions: outgoing.mentions, edited_at: null, deleted: false, created_at: new Date().toISOString(), expires_at: null,
      envelope: null, reactions: [], starred: false, poll: null, content, state: "pending",
    };
    setPending((p) => [placeholder, ...p]);
    glideTo(0);
    const job: Queued = { localId, content, outgoing, reply };
    if (!readyRef.current) { queued.current.push(job); return; }
    await deliver(job);
  };

  const retry = (message: UiMessage) => {
    setPending((p) => p.filter((m) => m.localId !== message.localId));
    if (message.content) void send({ content: message.content, mentions: message.mentions });
  };

  // Eased jumps (pinned / replied-to message, back to the newest after sending).
  const scrollY = useRef(0);
  const viewport = useRef(0);
  const contentHeight = useRef(0);
  const frames = useRef(new Map<string, { y: number; height: number }>());
  const stopGlide = useRef<(() => void) | null>(null);
  const glideTo = (offset: number) => {
    stopGlide.current?.();
    const to = Math.max(0, Math.min(offset, Math.max(0, contentHeight.current - viewport.current)));
    if (reduce) { list.current?.scrollToOffset({ offset: to, animated: false }); return; }
    stopGlide.current = animateScroll({
      from: scrollY.current,
      to,
      step: (value) => list.current?.scrollToOffset({ offset: value, animated: false }),
      done: () => { stopGlide.current = null; },
    });
  };
  const jumpToMessage = (messageId: string) => {
    const index = rows.findIndex((r) => r.kind === "msg" && r.message.id === messageId);
    if (index < 0) { showToast("Scroll up to load that message."); return; }
    const frame = frames.current.get(messageId);
    if (frame) glideTo(frame.y + frame.height / 2 - viewport.current / 2);
    else list.current?.scrollToIndex({ index, animated: !reduce, viewPosition: 0.5 });
  };
  // Each row reports where it sits, so a jump knows its exact target. A new message at
  // the bottom moves every row (they report again); rows off screen are forgotten.
  const Cell = useMemo(() => function ChatCell({ cellKey, onLayout, children, style, onFocusCapture }: { cellKey: string; children?: ReactNode; style?: StyleProp<ViewStyle>; onLayout?: (event: LayoutChangeEvent) => void; onFocusCapture?: (event: FocusEvent) => void }) {
    return (
      <View
        style={style}
        onFocusCapture={onFocusCapture}
        onLayout={(event) => {
          const { y, height } = event.nativeEvent.layout;
          frames.current.set(cellKey, { y, height });
          onLayout?.(event);
        }}
      >
        {children}
      </View>
    );
  }, []);

  const canEdit = (m: UiMessage) => m.sender_id === userId && !m.deleted && m.content?.t === "text" && Date.now() - new Date(m.created_at).getTime() < EDIT_MINUTES * 60_000;
  const isAdmin = Boolean(chat?.me?.admin || chat?.me?.staff);

  const actionsFor = async (m: UiMessage) => {
    if (m.localId) { if (m.state === "failed") retry(m); return; }
    if (m.deleted || m.kind === "system") return;
    haptic.tap();
    const own = m.sender_id === userId;
    const choice = await showDialog({
      title: "Message",
      actions: [
        ...QUICK.map((emoji) => ({ id: `react:${emoji}`, label: `React ${emoji}` })),
        { id: "reply", label: "Reply" },
        ...(m.content?.body ? [{ id: "copy", label: "Copy text" }] : []),
        { id: "forward", label: "Forward" },
        { id: "star", label: m.starred ? "Unstar" : "Star" },
        ...(isAdmin || chat?.kind === "dm" || chat?.kind === "saved" ? [{ id: "pin", label: chat?.pins?.some((p) => p.message_id === m.id) ? "Unpin" : "Pin" }] : []),
        ...(canEdit(m) ? [{ id: "edit", label: "Edit" }] : []),
        { id: "delete-me", label: "Delete for me", style: "destructive" as const },
        ...(own || isAdmin ? [{ id: "delete-all", label: "Delete for everyone", style: "destructive" as const }] : []),
        ...(!own ? [{ id: "report", label: "Report", style: "destructive" as const }] : []),
        { id: "cancel", label: "Cancel", style: "cancel" as const },
      ],
    });
    try {
      if (!choice || choice === "cancel") return;
      if (choice.startsWith("react:")) {
        const emoji = choice.slice(6);
        const mine = m.reactions.find((r) => r.mine)?.emoji;
        await react(m.id, mine === emoji ? null : emoji);
        void refreshOne(m.id);
      } else if (choice === "reply") setReplyTo(m);
      else if (choice === "copy") { await Clipboard.setStringAsync(m.content?.body ?? ""); showToast("Copied"); }
      else if (choice === "forward") setForwarding(m);
      else if (choice === "star") { await star(m.id, !m.starred); void refreshOne(m.id); showToast(m.starred ? "Removed from starred" : "Starred"); }
      else if (choice === "pin") { const on = !chat?.pins?.some((p) => p.message_id === m.id); await pin(m.id, on); void info.refetch(); showToast(on ? "Pinned" : "Unpinned"); }
      else if (choice === "edit") setEditing(m);
      else if (choice === "delete-me" || choice === "delete-all") {
        const all = choice === "delete-all";
        if (!(await confirmDialog({ title: all ? "Delete for everyone?" : "Delete for you?", message: all ? "It will be removed for everyone in this chat." : "Others can still see it.", confirmLabel: "Delete", destructive: true }))) return;
        await deleteMessage(m.id, all);
        setMessages((current) => (all ? current.map((x) => (x.id === m.id ? { ...x, deleted: true, content: null } : x)) : current.filter((x) => x.id !== m.id)));
        await forget(id, [m.id]);
      } else if (choice === "report") {
        const reason = await showDialog({ title: "Report message", message: "Epe Lawa will review it. In encrypted chats, reporting shares this message's text with the team.", actions: [...REPORT_REASONS.map((r) => ({ id: r.value, label: r.label })), { id: "cancel", label: "Cancel", style: "cancel" }] });
        if (!reason || reason === "cancel") return;
        await report("message", { conversation: id, message: m.id, user: m.sender_id, reason, evidence: chat?.e2ee && m.content ? [{ id: m.id, content: m.content, at: m.created_at }] : null });
        showToast("Thanks. The report was sent.");
      }
    } catch (error) {
      showToast(errorMessage(error));
    }
  };

  const shown = useMemo(() => {
    const all = [...pending, ...messages];
    if (!searching || needle.trim().length < 2) return all;
    const q = needle.trim().toLowerCase();
    return all.filter((m) => [m.content?.body, m.content?.media?.name, m.content?.poll?.question].filter(Boolean).join(" ").toLowerCase().includes(q));
  }, [messages, pending, searching, needle]);

  const rows = useMemo(() => {
    const out: Row[] = [];
    shown.forEach((message, index) => {
      out.push({ kind: "msg", key: message.id, message });
      const next = shown[index + 1];
      if (!next || lagosDay(next.created_at) !== lagosDay(message.created_at)) out.push({ kind: "day", key: `day-${lagosDay(message.created_at)}`, label: dayLabel(message.created_at) });
    });
    return out;
  }, [shown]);

  const others = (chat?.members ?? []).filter((m) => m.user_id !== userId);
  const tick = (m: UiMessage): "pending" | "failed" | "sent" | "delivered" | "read" | null => {
    if (m.sender_id !== userId) return null;
    if (m.state === "pending" || m.state === "failed") return m.state;
    if (!others.length || chat?.kind === "general" || chat?.kind === "channel") return "sent";
    if (others.every((o) => o.last_read_at && o.last_read_at >= m.created_at)) return "read";
    if (others.every((o) => o.last_delivered_at && o.last_delivered_at >= m.created_at)) return "delivered";
    return "sent";
  };

  if (!id || info.data === null || (info.data && !info.data.member && info.data.kind !== "group")) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.xl }]}>
        <EmptyState icon="chatbubbles-outline" title="Chat not available" note="It may have been removed, or you're not in it." actionLabel="Go to chats" onAction={() => router.replace("/(tabs)/square" as Href)} />
      </View>
    );
  }
  if (chat && !chat.member) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + spacing.xl }]}>
        <EmptyState icon="people-outline" title={chat.title ?? "Group"} note={`${chat.members_count} members. Join from Square → Groups${chat.join_approval ? " (an admin approves requests)" : ""}.`} actionLabel="Go to groups" onAction={() => router.replace("/(tabs)/square" as Href)} />
      </View>
    );
  }

  const title = chat?.kind === "dm" ? chat.peer?.display_name ?? "Chat" : chat?.kind === "saved" ? "Saved Messages" : chat?.title ?? "Chat";
  const subtitle = typingNames.length
    ? `${typingNames.slice(0, 2).join(", ")} ${typingNames.length === 1 ? "is" : "are"} typing…`
    : chat?.kind === "dm" ? lastSeen(chat.peer?.last_seen_at, now) ?? (chat.e2ee ? "End-to-end encrypted" : "")
    : chat?.kind === "saved" ? "Only you can see this"
    : chat ? `${chat.members_count} ${chat.members_count === 1 ? "member" : "members"}${chat.disappearing_seconds ? " · disappearing on" : ""}` : "";

  const disabledReason = !chat ? null
    : chat.disabled ? `This group was disabled by Epe Lawa${chat.disabled_reason ? `: ${chat.disabled_reason}` : "."}`
    : chat.e2ee && !device.approved ? chatErrorText("device_pending")
    : chat.kind === "dm" && chat.peer?.send_block ? chatErrorText(chat.peer.send_block)
    : chat.locked && !chat.me?.staff ? chatErrorText("locked")
    : (chat.kind === "channel" || chat.post_policy === "admins") && !isAdmin ? "Only admins can send messages here."
    : chat.me?.post_muted_until && new Date(chat.me.post_muted_until).getTime() > now ? chatErrorText("chat_muted")
    : null;

  const changed = chat?.kind === "dm" && chat.peer ? identityChangedAt(chat.peer.user_id) : null;
  // Only shown when there is nothing else on screen; with cached messages the banner says it instead.
  const blockingError = loaded ? null : loadError ?? (info.isError && !info.isFetching && !chat ? info.error : null) ?? (device.failed && chat?.e2ee ? device.failed : null);
  const connecting = !blockingError && (slow || stale || (!online && Boolean(chat)));
  const pins = chat?.pins ?? [];
  const pinShown = pins.length ? pins[pinIndex % pins.length] : null;
  const pinText = pinShown ? (pinShown.body ?? previewOf(messages.find((m) => m.id === pinShown.message_id)?.content ?? null, chat?.e2ee ? "e2ee" : undefined)) : "";

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]} onLayout={(event) => setHeaderHeight(event.nativeEvent.layout.height)}>
        <Pressable onPress={goBack} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Back"><Ionicons name="arrow-back" size={24} color={colors.white} /></Pressable>
        {searching ? (
          <TextInput value={needle} onChangeText={setNeedle} autoFocus placeholder="Search in this chat" placeholderTextColor={colors.silver} style={styles.search} accessibilityLabel="Search in this chat" />
        ) : (
          <Pressable onPress={() => router.push(`/chat-info/${id}` as Href)} style={styles.headerMain} accessibilityRole="button" accessibilityLabel={`${title}. Chat info`}>
            {chat ? <ChatAvatar kind={chat.kind} title={title} photoKey={chat.kind === "dm" ? chat.peer?.avatar_key ?? null : chat.photo_key} size={38} /> : null}
            <View style={styles.flex}>
              <AppText variant="subtitle" tone="inverse" numberOfLines={1}>{title}</AppText>
              {subtitle ? <AppText variant="caption" tone="inverseMuted" numberOfLines={1}>{subtitle}</AppText> : null}
            </View>
          </Pressable>
        )}
        <Pressable onPress={() => { setSearching(!searching); setNeedle(""); }} style={styles.headerButton} accessibilityRole="button" accessibilityLabel={searching ? "Close search" : "Search in this chat"}>
          <Ionicons name={searching ? "close" : "search"} size={22} color={colors.white} />
        </Pressable>
      </View>

      {pinShown ? (
        <Pressable
          onPress={() => {
            setPinIndex((i) => i + 1);
            jumpToMessage(pinShown.message_id);
          }}
          style={styles.pinBar}
          accessibilityRole="button"
          accessibilityLabel={`Pinned message: ${pinText}. Tap to show`}
        >
          <Ionicons name="pin" size={16} color={colors.royalSteel} />
          <AppText variant="small" numberOfLines={1} style={styles.flex}>{pinText || "Pinned message"}</AppText>
          {pins.length > 1 ? <AppText variant="caption">{(pinIndex % pins.length) + 1}/{pins.length}</AppText> : null}
        </Pressable>
      ) : null}

      {changed ? (
        <Pressable onPress={() => router.push({ pathname: "/chat-safety/[user]", params: { user: chat!.peer!.user_id, conversation: id } } as unknown as Href)} style={styles.notice} accessibilityRole="button">
          <Ionicons name="shield-outline" size={16} color={colors.warning} />
          <AppText variant="small" style={styles.flex}>{title}'s security code changed. Tap to verify.</AppText>
        </Pressable>
      ) : null}

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {blockingError ? (
          <ErrorState error={blockingError} title="Couldn't load messages" note={errorCopy(blockingError).note} retryLabel="Retry" onRetry={retryLoad} />
        ) : !loaded ? (
          // Plain views only: nothing here can catch a tap meant for the header or the composer.
          <View style={styles.pad} pointerEvents="none" accessibilityLabel="Loading messages">
            {[0, 1, 2].map((i) => <SkeletonRow key={i} height={56} />)}
            {settingUpKeys ? <AppText variant="caption" style={styles.center}>Securing this chat on your phone…</AppText> : null}
          </View>
        ) : (
          <Animated.View style={[styles.flex, { opacity: fade }]}>
          <FlatList
            ref={list}
            inverted
            data={rows}
            keyExtractor={(row) => row.key}
            CellRendererComponent={Cell}
            onEndReached={() => void loadOlder()}
            onEndReachedThreshold={0.3}
            onScrollToIndexFailed={() => showToast("Scroll up to load that message.")}
            contentContainerStyle={styles.listContent}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            // Long chats stay at 60 fps: only a few screens of bubbles exist at once.
            initialNumToRender={16}
            maxToRenderPerBatch={10}
            updateCellsBatchingPeriod={40}
            windowSize={11}
            removeClippedSubviews={Platform.OS === "android"}
            // A new message while you're reading older ones doesn't push the page; at the bottom it slides in.
            maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 120 }}
            scrollEventThrottle={16}
            onScroll={(event) => { scrollY.current = event.nativeEvent.contentOffset.y; }}
            onScrollBeginDrag={() => stopGlide.current?.()}
            onLayout={(event) => { viewport.current = event.nativeEvent.layout.height; }}
            onContentSizeChange={(_width, height) => { contentHeight.current = height; }}
            // Inverted list: the refresh pull is at the newest end, just above the composer.
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={pullToRefresh} tintColor={colors.royalSteel} colors={[colors.royalSteel]} />}
            ListFooterComponent={chat ? <ChatIntro chat={chat} title={title} /> : undefined}
            renderItem={({ item, index }) => {
              if (item.kind === "day") return <AppText variant="caption" style={styles.day}>{item.label}</AppText>;
              const m = item.message;
              const below = rows[index - 1];
              const grouped = below?.kind === "msg" && below.message.sender_id === m.sender_id;
              return (
                <Bubble
                  message={m}
                  own={m.sender_id === userId}
                  showSender={chat?.kind !== "dm" && chat?.kind !== "saved" && m.sender_id !== userId && !grouped}
                  tick={tick(m)}
                  e2ee={Boolean(chat?.e2ee)}
                  onLongPress={() => void actionsFor(m)}
                  onOpenMedia={(uri, video) => setViewer({ uri, video })}
                  onVote={(options) => void vote(m.id, options).then(() => refreshOne(m.id)).catch((e: unknown) => showToast(errorMessage(e)))}
                  onReplyPress={jumpToMessage}
                  onReact={(emoji) => void react(m.id, m.reactions.find((r) => r.mine)?.emoji === emoji ? null : emoji).then(() => refreshOne(m.id)).catch(() => undefined)}
                />
              );
            }}
          />
          </Animated.View>
        )}
        <Composer
          disabledReason={disabledReason}
          replyLabel={replyTo ? `Replying to ${replyTo.sender_id === userId ? "yourself" : replyTo.sender?.display_name ?? "message"}: ${previewOf(replyTo.content).slice(0, 80)}` : null}
          editing={Boolean(editing)}
          initialText={editing?.content?.body}
          members={chat?.members ?? []}
          myId={userId ?? ""}
          allowPolls={chat?.kind !== "dm"}
          onCancelContext={() => { setReplyTo(null); setEditing(null); }}
          onSend={(outgoing) => void send(outgoing)}
          onTyping={() => { if (privacy.data?.typing !== false) sendSignal("typing", { user_id: userId, name: myName }); }}
        />
      </KeyboardAvoidingView>

      {connecting ? (
        <View pointerEvents="none" style={[styles.connecting, { top: headerHeight + 6 }]} accessibilityLiveRegion="polite">
          <AppText variant="caption" style={styles.connectingText}>Connecting…</AppText>
        </View>
      ) : null}

      <MediaViewer item={viewer} onClose={() => setViewer(null)} />
      <ForwardSheet message={forwarding} onClose={() => setForwarding(null)} userId={userId} />
    </View>
  );
}

function ChatIntro({ chat, title }: { chat: ChatInfo; title: string }) {
  const note = chat.kind === "saved" ? "Keep notes, links and files here. End-to-end encrypted between your devices."
    : chat.e2ee ? "Messages and calls in this chat are end-to-end encrypted. Only people in this chat can read them, not even Epe Lawa."
    : chat.kind === "general" ? "Everyone in Epe Lawa is here. This room is encrypted in transit and at rest and moderated by Epe Lawa. Be kind."
    : "This channel is encrypted in transit and at rest. Only admins post here.";
  return (
    <View style={styles.intro}>
      <ChatAvatar kind={chat.kind} title={title} photoKey={chat.kind === "dm" ? chat.peer?.avatar_key ?? null : chat.photo_key} size={64} />
      <AppText variant="title" style={styles.center}>{title}</AppText>
      {chat.about ? <AppText variant="small" tone="soft" style={styles.center}>{chat.about}</AppText> : null}
      <View style={styles.introNote}>
        <Ionicons name={chat.e2ee ? "lock-closed" : "shield-checkmark-outline"} size={14} color={colors.royalSteel} />
        <AppText variant="caption" style={[styles.center, styles.flex]}>{note}</AppText>
      </View>
      {chat.rules ? <AppText variant="caption" style={styles.center}>Rules: {chat.rules}</AppText> : null}
    </View>
  );
}

function Bubble({ message: m, own, showSender, tick, e2ee, onLongPress, onOpenMedia, onVote, onReplyPress, onReact }: {
  message: UiMessage; own: boolean; showSender: boolean; tick: ReturnType<() => "pending" | "failed" | "sent" | "delivered" | "read" | null>; e2ee: boolean;
  onLongPress: () => void; onOpenMedia: (uri: string, video: boolean) => void; onVote: (options: number[]) => void; onReplyPress: (id: string) => void; onReact: (emoji: string) => void;
}) {
  const router = useRouter();
  if (m.kind === "system") return <AppText variant="caption" style={styles.system}>{m.content?.body ?? m.body}</AppText>;
  const c = m.content;
  const deleted = m.deleted;
  const locked = m.state === "locked";
  const failed = m.state === "failed";
  return (
    <View style={[styles.bubbleWrap, own ? styles.right : styles.left]}>
      {showSender ? (
        <Pressable onPress={() => m.sender?.handle && router.push(`/member/${m.sender.handle}` as Href)} style={styles.senderRow} accessibilityRole="link">
          <Avatar name={m.as_org ? "Epe Lawa" : m.sender?.display_name ?? "Member"} uri={publicMediaUrl(m.sender?.avatar_key)} size={20} />
          <AppText variant="caption" tone="accent" style={styles.bold}>{m.as_org ? "Epe Lawa" : m.sender?.display_name ?? "Member"}</AppText>
          {m.sender?.verified || m.as_org ? <Ionicons name="checkmark-circle" size={12} color={colors.cobalt} /> : null}
        </Pressable>
      ) : null}
      <Pressable onLongPress={onLongPress} onPress={failed ? onLongPress : undefined} delayLongPress={300} accessibilityHint={failed ? "Tap to retry" : "Long-press for options"}
        style={[styles.bubble, own ? styles.own : styles.other, (deleted || locked) && styles.muted]}>
        {m.forwarded ? <AppText variant="caption" tone={own ? "inverseMuted" : "muted"} style={styles.italic}>Forwarded</AppText> : null}
        {c?.reply ? (
          <Pressable onPress={() => onReplyPress(c.reply!.id)} style={[styles.quote, own && styles.quoteOwn]} accessibilityRole="button" accessibilityLabel={`Reply to ${c.reply.preview}`}>
            {c.reply.sender ? <AppText variant="caption" tone={own ? "inverse" : "accent"} style={styles.bold}>{c.reply.sender}</AppText> : null}
            <AppText variant="caption" tone={own ? "inverseMuted" : "muted"} numberOfLines={2}>{c.reply.preview}</AppText>
          </Pressable>
        ) : null}
        {deleted ? <AppText variant="body" tone="muted" style={styles.italic}>Message deleted</AppText>
          : locked ? (
            <View style={styles.lockedRow}>
              <Ionicons name="lock-closed" size={14} color={colors.inkMuted} />
              <AppText variant="small" tone="muted" style={styles.italic}>{e2ee ? "This message was sent before this phone was set up, so it can't be read here." : "Message not available"}</AppText>
            </View>
          ) : c ? (
            <View style={styles.parts}>
              {c.t === "image" && c.media ? <ImagePart media={c.media} onOpen={(uri) => onOpenMedia(uri, false)} /> : null}
              {c.t === "video" && c.media ? <VideoPart media={c.media} onOpen={(uri) => onOpenMedia(uri, true)} /> : null}
              {c.t === "voice" && c.media ? <VoicePart media={c.media} own={own} /> : null}
              {c.t === "document" && c.media ? <DocumentPart media={c.media} own={own} /> : null}
              {c.t === "location" && c.location ? <LocationPart location={c.location} own={own} /> : null}
              {c.t === "poll" && c.poll ? <PollPart poll={c.poll} results={m.poll} own={own} onVote={onVote} /> : null}
              {c.t === "share" && c.share ? <LinkCard link={c.share} own={own} /> : null}
              {c.body ? <RichText text={c.body} own={own} /> : null}
              {c.link ? <LinkCard link={c.link} own={own} /> : null}
              {!c.media && (c.t === "image" || c.t === "video" || c.t === "voice" || c.t === "document") && m.state === "pending" ? <AppText variant="small" tone={own ? "inverseMuted" : "muted"}>Uploading…</AppText> : null}
            </View>
          ) : null}
        {failed ? <AppText variant="caption" tone={own ? "inverse" : "danger"}>{m.body ?? "Not sent."} Tap to retry.</AppText> : null}
        <View style={styles.meta}>
          {m.starred ? <Ionicons name="star" size={11} color={own ? colors.white : colors.warning} /> : null}
          {m.edited_at && !deleted ? <AppText variant="caption" tone={own ? "inverseMuted" : "muted"} style={styles.time}>edited</AppText> : null}
          <AppText variant="caption" tone={own ? "inverseMuted" : "muted"} style={styles.time}>{clock(m.created_at)}</AppText>
          {tick ? <TickIcon tick={tick} /> : null}
        </View>
      </Pressable>
      {m.reactions.length ? (
        <View style={[styles.reactions, own ? styles.right : styles.left]}>
          {m.reactions.map((r) => (
            <Pressable key={r.emoji} onPress={() => onReact(r.emoji)} style={[styles.reaction, r.mine && styles.reactionMine]} accessibilityRole="button" accessibilityLabel={`${r.emoji} ${r.count}${r.mine ? ", yours. Tap to remove" : ". Tap to react"}`}>
              <AppText variant="caption">{r.emoji} {r.count > 1 ? r.count : ""}</AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function TickIcon({ tick }: { tick: "pending" | "failed" | "sent" | "delivered" | "read" }) {
  const map = { pending: "time-outline", failed: "alert-circle", sent: "checkmark", delivered: "checkmark-done", read: "checkmark-done" } as const;
  const label = { pending: "Sending", failed: "Not sent", sent: "Sent", delivered: "Delivered", read: "Read" }[tick];
  return <Ionicons name={map[tick]} size={14} color={tick === "read" ? colors.iceBlue : tick === "failed" ? colors.white : "rgba(255,255,255,0.75)"} accessibilityLabel={label} />;
}

function ForwardSheet({ message, onClose, userId }: { message: UiMessage | null; onClose: () => void; userId: string | null }) {
  const inbox = useQuery({ queryKey: [...INBOX_KEY, "forward"], queryFn: fetchInbox, enabled: Boolean(message) });
  const [busy, setBusy] = useState<string | null>(null);
  const forward = async (target: InboxRow) => {
    if (!message?.content || !userId) return;
    setBusy(target.id);
    try {
      const info = await fetchInfo(target.id);
      if (!info) throw new AppError("not_found", "chat_forward");
      const { reply: _reply, ...content } = message.content;
      void _reply;
      const result = await sendContent(userId, info, content, { forwarded: true });
      await remember(target.id, result.id, content);
      showToast(`Forwarded to ${target.title}`);
      onClose();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Sheet visible={Boolean(message)} onClose={onClose} title="Forward to">
      <View style={styles.forwardList}>
        {(inbox.data ?? []).filter((r) => !r.disabled).slice(0, 30).map((row) => (
          <Pressable key={row.id} disabled={Boolean(busy)} onPress={() => void forward(row)} style={({ pressed }) => [styles.forwardRow, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`Forward to ${row.title}`}>
            <ChatAvatar kind={row.kind} title={row.title} photoKey={row.photo_key} size={36} />
            <AppText variant="body" style={styles.flex} numberOfLines={1}>{row.title}</AppText>
            {busy === row.id ? <AppText variant="caption">Sending…</AppText> : <Ionicons name="send-outline" size={18} color={colors.royalSteel} />}
          </Pressable>
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  italic: { fontStyle: "italic" },
  center: { textAlign: "center" },
  pressed: { opacity: 0.75 },
  pad: { padding: spacing.lg, gap: spacing.md },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.xs, backgroundColor: colors.navy, paddingHorizontal: spacing.xs, paddingBottom: spacing.sm },
  headerButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
  search: { flex: 1, height: 40, borderRadius: radius.pill, backgroundColor: "rgba(255,255,255,0.14)", color: colors.white, paddingHorizontal: spacing.md, fontSize: 15 },
  pinBar: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, minHeight: 44, backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  notice: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: colors.mist },
  listContent: { paddingHorizontal: spacing.md, paddingVertical: spacing.md, gap: 4 },
  day: { alignSelf: "center", marginVertical: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: colors.mist, overflow: "hidden" },
  system: { alignSelf: "center", textAlign: "center", marginVertical: 4, maxWidth: "85%" },
  intro: { alignItems: "center", gap: spacing.xs, paddingVertical: spacing.xl, paddingHorizontal: spacing.lg },
  introNote: { flexDirection: "row", gap: 6, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.iceBlue, alignItems: "flex-start", marginTop: spacing.sm },
  bubbleWrap: { maxWidth: "84%", gap: 2 },
  left: { alignSelf: "flex-start" },
  right: { alignSelf: "flex-end" },
  senderRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm, marginLeft: 2 },
  bubble: { borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: 4 },
  own: { backgroundColor: colors.royalSteel, borderBottomRightRadius: 6 },
  other: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.hairline, borderBottomLeftRadius: 6 },
  muted: { backgroundColor: colors.mist, borderWidth: 0 },
  parts: { gap: 6 },
  quote: { borderLeftWidth: 3, borderLeftColor: colors.cobalt, paddingLeft: spacing.sm, paddingVertical: 2, backgroundColor: colors.cloud, borderRadius: 6 },
  quoteOwn: { borderLeftColor: colors.white, backgroundColor: "rgba(255,255,255,0.14)" },
  lockedRow: { flexDirection: "row", gap: 6, alignItems: "flex-start" },
  meta: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-end" },
  time: { fontSize: 11 },
  reactions: { flexDirection: "row", gap: 4, marginTop: -2 },
  reaction: { paddingHorizontal: 8, minHeight: 28, justifyContent: "center", borderRadius: 14, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.hairline },
  reactionMine: { borderColor: colors.cobalt, backgroundColor: colors.iceBlue },
  forwardList: { paddingBottom: spacing.md },
  connecting: { position: "absolute", alignSelf: "center", paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: "rgba(16, 24, 48, 0.78)" },
  connectingText: { color: colors.white },
  forwardRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 52 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
