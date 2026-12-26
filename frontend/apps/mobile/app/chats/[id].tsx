import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from "react";
import {
  ActivityIndicator, Animated, BackHandler, Easing, FlatList, Platform, Pressable, Share, StyleSheet, TextInput, View,
  type FocusEvent, type LayoutChangeEvent, type StyleProp, type ViewStyle,
} from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, shadow, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Sheet } from "../../src/components/ui/sheet";
import { goBack } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { HEADER_NUDGE } from "../../src/components/ui/detail-header";
import { useKeyboardInset } from "../../src/lib/keyboard";
import { UploadStatus } from "../../src/features/chat/components/upload-status";
import { setActiveChat } from "../../src/features/chat/active-chat";
import { confirmDialog, showDialog, showToast } from "../../src/components/ui/dialog";
import { useAuth } from "../../src/stores/auth";
import { useAuthGate } from "../../src/lib/auth-intent";
import { publicMediaUrl } from "../../src/lib/media";
import { haptic } from "../../src/lib/haptics";
import { AppError, errorCopy, errorMessage, isRetryable, toAppError } from "../../src/lib/errors";
import { useReduceMotion } from "../../src/lib/motion";
import { animateScroll } from "../../src/lib/smooth-scroll";
import { observePendingTask, singleFlight } from "../../src/lib/pending-task";
import { DeadlineError, isAbort, withDeadline } from "../../src/lib/with-timeout";
import {
  chatErrorText, clearChat, clientUuid, deleteChat, deleteMessage, deleteMessages, fetchInbox, friendsList, markUnread, removeFriend, openDm, fetchInfo, fetchMessage, fetchPage, INBOX_KEY, markRead, PAGE, pin, previewOf, privacyGet, react, report,
  REPORT_REASONS, star, UNREAD_KEY, vote, type ChatContent, type ChatInfo, type InboxRow,
} from "../../src/features/chat/api";
import { dropConversation, editContent, forget, remember, resolveMessages, sendContent, type UiMessage } from "../../src/features/chat/engine";
import { findBlockedPhrase } from "../../src/features/chat/blocked-words";
import { answerRequests, askForMissing } from "../../src/features/chat/resend";
import { cancelQueued, claimChat, dropOutbox, markOutbox, outboxIdle, putOutbox, readOutbox, releaseChat, sendQueued, type OutboxItem } from "../../src/features/chat/outbox";
import { saveReceivedSticker } from "../../src/features/chat/stickers";
import { ensureDevice, identityChangedAt } from "../../src/features/chat/crypto/e2ee";
import { useChatTopic } from "../../src/features/chat/live";
import { DEVICE_TIMEOUT_MS, LOAD_TIMEOUT_MS, loadWithRetry, logChatError, RETRY_DELAY_MS, SLOW_AFTER_MS, WATCHDOG_MS } from "../../src/features/chat/load";
import { peekSnapshot, readSnapshot, saveSnapshot } from "../../src/features/chat/snapshot";
import { usePresence, useNow } from "../../src/features/chat/hooks";
import { clock, dayLabel, emojiOnlyCount, lagosDay, lastSeen } from "../../src/features/chat/format";
import { connectionSnapshot, onReconnect, useConnection } from "../../src/lib/connection";
import { ChatAvatar } from "../../src/features/chat/components/chat-avatar";
import { Composer, type Outgoing } from "../../src/features/chat/components/composer";
import { MessageMenu, type MenuAction, type MenuTarget } from "../../src/features/chat/components/message-menu";
import { StickerPart } from "../../src/features/chat/components/sticker-view";
import {
  BigEmoji, DocumentPart, ImagePart, LinkCard, LocationPart, MediaViewer, PollPart, RichText, VideoPart, VoicePart,
} from "../../src/features/chat/components/message-parts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDIT_MINUTES = 15;

type Row = { kind: "day"; key: string; label: string } | { kind: "unread"; key: string; label: string } | { kind: "msg"; key: string; message: UiMessage };

/** Scrolled further up than this (px): the "jump to latest" button shows. */
const JUMP_AFTER = 480;

/** "Message info": when it was sent and edited, and (for yours) who has it and who read it. */
function messageInfo(m: UiMessage, chat: ChatInfo | null | undefined, userId: string | null): string {
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });
  const lines = [`${m.sender_id === userId ? "Sent" : "Received"}: ${when(m.created_at)}`];
  if (m.edited_at) lines.push(`Edited: ${when(m.edited_at)}`);
  if (m.expires_at) lines.push(`Disappears: ${when(m.expires_at)}`);
  if (m.sender_id === userId && chat && chat.kind !== "general" && chat.kind !== "channel" && chat.kind !== "saved") {
    const others = (chat.members ?? []).filter((x) => x.user_id !== userId);
    const read = others.filter((x) => x.last_read_at && x.last_read_at >= m.created_at);
    const delivered = others.filter((x) => x.last_delivered_at && x.last_delivered_at >= m.created_at);
    if (chat.kind === "dm") lines.push(read.length ? "Read" : delivered.length ? "Delivered" : "Sent, not delivered yet");
    else {
      lines.push(`Read by ${read.length} of ${others.length}`);
      if (read.length && read.length <= 8) lines.push(read.map((x) => x.display_name).join(", "));
      lines.push(`Delivered to ${delivered.length} of ${others.length}`);
    }
  }
  if (m.forwarded) lines.push("Forwarded");
  if (chat?.e2ee) lines.push("Encrypted chat");
  return lines.join("\n");
}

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
// Reopening/retrying the same setup must not enqueue duplicate key registration.
const prepareChatDevice = singleFlight(ensureDevice);

function afterOpen(work: () => void): () => void {
  if (typeof requestIdleCallback === "function") {
    const handle = requestIdleCallback(work, { timeout: 400 });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(work, 250);
  return () => clearTimeout(timer);
}


/** A message waiting to go out (also written to the outbox, so leaving the chat keeps it). */
type Queued = OutboxItem;
type DeviceState = { id: number | null; approved: boolean; failed: unknown; busy: boolean };

function ChatScreen({ id }: { id: string }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const gate = useAuthGate();
  const reduce = useReduceMotion();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const now = useNow();
  // Calm status (a weak signal's flicker is ignored): drives the header line and when to load.
  const connection = useConnection();
  const offline = connection === "offline";
  /** Offline, or back but not steady yet: don't start loads that would just fail. */
  const waiting = connection !== "online";
  // Seen before in this session: its messages are on screen from the first frame.
  const [initial] = useState(() => (id ? peekSnapshot(id) : null));
  const [messages, setMessages] = useState<UiMessage[]>(() => initial?.messages ?? []);
  const [pending, setPending] = useState<UiMessage[]>([]);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  /** Something real is on screen (cached or fresh): the skeleton never comes back. */
  const [loaded, setLoaded] = useState(() => Boolean(initial?.messages.length));
  /**
   * The saved copy from an earlier launch has been looked for. Until then the
   * message area stays plain (no skeleton, no "Securing…"): for a chat opened
   * before, its messages appear in a moment instead of a loading screen.
   */
  const [snapshotChecked, setSnapshotChecked] = useState(() => Boolean(initial));
  /** Unread when the chat was opened: the "New messages" line sits above them. */
  const [unreadAtOpen] = useState(() => {
    const lists = client.getQueriesData<InboxRow[]>({ queryKey: INBOX_KEY });
    for (const [, rows] of lists) {
      const row = rows?.find((r) => r.id === id);
      if (row) return row.unread;
    }
    return 0;
  });
  const screenRef = useRef<ComponentRef<typeof View>>(null);
  const keyboard = useKeyboardInset(screenRef);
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
  const [forwarding, setForwarding] = useState<UiMessage[] | null>(null);
  /** Select mode (long-press → Select): ids of the chosen messages. */
  const [selected, setSelected] = useState<Record<string, true>>({});
  const selectedCount = Object.keys(selected).length;
  const selecting = selectedCount > 0;
  const [searching, setSearching] = useState(false);
  const [needle, setNeedle] = useState("");
  const [pinIndex, setPinIndex] = useState(0);
  const [menu, setMenu] = useState<{ message: UiMessage; target: MenuTarget } | null>(null);
  /** Scrolled up away from the newest message, and how many arrived since. */
  const [awayFromLatest, setAwayFromLatest] = useState(false);
  const [unseen, setUnseen] = useState(0);
  const [olderBusy, setOlderBusy] = useState(false);
  const [olderFailed, setOlderFailed] = useState(false);
  /** After a failed "earlier messages" load, scrolling doesn't retry again until this time (a tap always does). */
  const olderRetryAt = useRef(0);
  const awayRef = useRef(false);
  const list = useRef<FlatList<Row>>(null);
  const loadingOlder = useRef(false);
  const fade = useRef(new Animated.Value(loaded ? 1 : 0)).current;

  useEffect(() => { if (!userId) gate(`/chats/${id}`); }, [gate, id, userId]);
  // While this chat is on screen its own pushes stay quiet (the messages appear here anyway).
  useFocusEffect(useCallback(() => {
    if (!id) return undefined;
    setActiveChat(id);
    return () => setActiveChat(null);
  }, [id]));
  // Back from approving this phone (Chat devices, email code): check again straight away.
  const devicePendingRef = useRef(false);
  useFocusEffect(useCallback(() => {
    if (devicePendingRef.current) setDeviceAttempt((n) => n + 1);
  }, []));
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
  devicePendingRef.current = Boolean(chat?.e2ee && !device.approved);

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
      if (live) setSnapshotChecked(true);
      if (!live || !snap || fetchedRef.current) return;
      if (snap.info) setSnapshotInfo((current) => current ?? snap.info);
      if (snap.messages.length) {
        setMessages((current) => (current.length ? current : snap.messages));
        setLoaded(true);
      }
    }, () => { if (live) setSnapshotChecked(true); });
    return () => { live = false; };
  }, [id, initial]);

  // E2EE: this phone needs approved keys before it can read or send. Started after the
  // screen opens, with a deadline; a failure shows Retry instead of an endless skeleton.
  useEffect(() => {
    if (!userId || !chat?.e2ee) return;
    let live = true;
    setDevice((d) => ({ ...d, failed: null, busy: d.id === null }));
    let detach: (() => void) | undefined;
    const cancel = afterOpen(() => {
      const failed = (error: unknown) => {
        if (!live) return;
        logChatError("device", error, { chat: id, e2ee: true, cached: loadedRef.current });
        setDevice((d) => ({ ...d, failed: error, busy: false }));
      };
      detach = observePendingTask(prepareChatDevice(userId), {
        timeoutMs: DEVICE_TIMEOUT_MS,
        onTimeout: () => failed(new DeadlineError("e2ee_device", DEVICE_TIMEOUT_MS)),
        onSuccess: ({ store, approved }) => {
          if (live) setDevice({ id: store.deviceId, approved, failed: null, busy: false });
        },
        onError: failed,
      });
    });
    return () => { live = false; cancel(); detach?.(); };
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
    // Offline: nothing to try. Cached messages stay; a chat never opened waits calmly; the
    // first real reconnection loads (onReconnect below). A pull-to-refresh still says so.
    if (connectionSnapshot().status !== "online") {
      if (loadedRef.current) setStale(true);
      if (mode === "refresh") showToast("You're offline. Messages will update when you're back online.");
      return;
    }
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

  // Properly back online (not every flicker of a weak signal): catch up once if we're behind.
  useEffect(() => onReconnect(() => {
    if (!staleRef.current && loadedRef.current && !deviceRef.current.failed) return;
    setLoadError(null);
    setOlderFailed(false);
    olderRetryAt.current = 0;
    if (deviceRef.current.failed) setDeviceAttempt((n) => n + 1);
    void loadLatestRef.current("open");
  }), []);

  // Cached messages that didn't refresh: try again quietly now and then while online.
  useEffect(() => {
    if (!stale || offline) return undefined;
    const timer = setTimeout(() => void loadLatestRef.current("live"), 20_000);
    return () => clearTimeout(timer);
  }, [stale, offline]);

  // Whatever went wrong or never answered, a screen with nothing to show stops waiting.
  const settingUpKeys = Boolean(chat?.e2ee && device.busy);
  useEffect(() => {
    // Offline isn't "stuck": the calm offline view shows instead and the reconnection loads.
    if (loaded || loadError || waiting) return;
    const timer = setTimeout(() => {
      if (loadedRef.current || !alive.current) return;
      const error = new AppError("timeout", "chat_open");
      logChatError("watchdog", error, { chat: id, e2ee: chatRef.current?.e2ee, cached: false });
      setLoadError(error);
    }, settingUpKeys ? DEVICE_TIMEOUT_MS + 5_000 : WATCHDOG_MS);
    return () => clearTimeout(timer);
  }, [loaded, loadError, attempt, settingUpKeys, id, waiting]);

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
    haptic.select();
    setRefreshing(true);
    void Promise.allSettled([loadLatest("refresh"), info.refetch()]).finally(() => { if (alive.current) setRefreshing(false); });
  };

  const loadOlder = async (tapped = false) => {
    const c = chatRef.current;
    if (!hasOlder || loadingOlder.current || !messages.length || !c || !userId) return;
    // Offline: everything this phone already kept is on screen; only earlier pages
    // (still on the server) wait for the connection. A tap says so, plainly.
    if (connectionSnapshot().status !== "online") {
      if (tapped) showToast("You're offline. Earlier messages load when you're back online.", { icon: "cloud-offline-outline" });
      return;
    }
    // Scrolling near the top fires again and again; after a failure only a tap or a pause retries.
    if (!tapped && Date.now() < olderRetryAt.current) return;
    loadingOlder.current = true;
    setOlderBusy(true);
    setOlderFailed(false);
    try {
      const signal = screenSignal.current;
      const rows = await withDeadline(fetchPage(id, c.e2ee ? deviceRef.current.id : null, messages[messages.length - 1]!.created_at, signal), LOAD_TIMEOUT_MS, "chat_messages_older", signal);
      const next = await resolveMessages(userId, c, rows);
      if (!alive.current) return;
      setMessages((current) => merge(current, next));
      setHasOlder(rows.length >= PAGE);
    } catch (error) {
      // Scrolling up again (or "Load earlier messages") retries.
      logChatError("older", error, { chat: id, e2ee: c.e2ee, cached: true });
      olderRetryAt.current = Date.now() + 15_000;
      if (alive.current) setOlderFailed(true);
    } finally {
      loadingOlder.current = false;
      if (alive.current) setOlderBusy(false);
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

  // Messages that came before this phone was set up: ask the senders' phones to
  // seal them again (once per message). The cloud copy usually answers first (engine.ts);
  // meanwhile they're left out of the list.
  const lockedIds = useMemo(
    () => messages.filter((m) => m.state === "locked" && !m.deleted && m.sender_id && m.sender_id !== userId).map((m) => m.id).join(","),
    [messages, userId],
  );
  useEffect(() => {
    if (!chat?.e2ee || !device.id || !device.approved || !lockedIds) return;
    const timer = setTimeout(() => void askForMissing(lockedIds.split(",")).catch(() => undefined), 1500);
    return () => clearTimeout(timer);
  }, [lockedIds, chat?.e2ee, device.id, device.approved]);
  // And answer anyone waiting for messages this phone sent.
  useEffect(() => {
    if (!chat?.e2ee || !device.id || !userId) return;
    void answerRequests(userId).catch(() => undefined);
  }, [chat?.e2ee, device.id, userId]);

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
  const disabledReasonRef = useRef<string | null>(null);

  const deliver = async (job: Queued) => {
    const c = liveInfoRef.current;
    const uid = userRef.current;
    if (!c || !uid) return;
    try {
      const result = await sendQueued(id, uid, job, c);
      if (!result) return; // Already on its way (sent in the background).
      if (!alive.current) return;
      // Swap the "sending" bubble for the sent one in the same render (it never
      // blinks out and back in), then fetch the server's copy to fill in the rest.
      const bubble = pendingRef.current.find((m) => m.localId === job.localId);
      if (bubble) setMessages((current) => merge(current, [{ ...bubble, id: result.id, created_at: result.created_at, localId: undefined, state: "sent", client_id: clientUuid(job.localId) }]));
      setPending((p) => p.filter((m) => m.localId !== job.localId));
      await refreshOne(result.id);
      void client.invalidateQueries({ queryKey: INBOX_KEY });
    } catch (error) {
      logChatError("send", error, { chat: c.id, e2ee: c.e2ee });
      const app = toAppError(error);
      const why = app.code ? chatErrorText(app.code) : errorMessage(error);
      // Kept in the outbox as "not sent": it shows again (with Retry) next time.
      void markOutbox(id, job.localId, why);
      if (!alive.current) return;
      setPending((p) => p.map((m) => (m.localId === job.localId ? { ...m, state: "failed", body: why } : m)));
      if (app.code === "device_pending") setDevice((d) => ({ ...d, approved: false }));
    }
  };

  /** Sending now would only fail: no chat yet, or no steady connection (it waits, then goes out). */
  const mustWait = () => !readyRef.current || connectionSnapshot().status !== "online";
  const flushQueued = () => {
    if (mustWait() || !queued.current.length) return;
    const jobs = queued.current.splice(0);
    void (async () => { for (const job of jobs) await deliver(job); })();
  };
  const flushRef = useRef(flushQueued);
  flushRef.current = flushQueued;

  useEffect(() => {
    if (ready) flushRef.current();
  }, [ready]);

  // Written while offline: goes out, in order, once the phone is properly back online.
  useEffect(() => onReconnect(() => flushRef.current()), []);

  // Messages still waiting are never dropped: while the chat is open it sends them;
  // after leaving, they go out in the background (or show here again next time).
  useEffect(() => {
    if (!id) return;
    claimChat(id);
    let live = true;
    void outboxIdle(id).then(() => readOutbox(id)).then((items) => {
      if (!live || !items.length || !userRef.current) return;
      const shownIds = new Set<string>();
      setPending((p) => {
        p.forEach((m) => m.localId && shownIds.add(m.localId));
        const restored = items.filter((item) => !shownIds.has(item.localId)).map((item) => placeholderFor(item, item.failed ? "failed" : "pending"));
        return [...p, ...restored].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      });
      const waiting = items.filter((item) => !item.failed && !shownIds.has(item.localId));
      queued.current.push(...waiting);
      flushRef.current();
    });
    return () => {
      live = false;
      releaseChat(id, userRef.current);
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cancel a photo, video or file that is still uploading: it disappears and is never sent.
  const cancelUpload = (localId: string) => {
    haptic.tap();
    queued.current = queued.current.filter((job) => job.localId !== localId);
    setPending((p) => p.filter((m) => m.localId !== localId));
    void cancelQueued(id, localId);
  };

  const placeholderFor = (item: OutboxItem, state: "pending" | "failed"): UiMessage => ({
    id: item.localId, localId: item.localId, conversation_id: id, sender_id: userRef.current, sender_device: deviceRef.current.id, sender: null, as_org: false,
    kind: item.content.t, body: item.failed ?? null, media: null, payload: null, reply_to: item.replyTo, forwarded: false, mentions: item.mentions, edited_at: null,
    deleted: false, created_at: new Date(item.at).toISOString(), expires_at: null, envelope: null, reactions: [], starred: false, poll: null, content: item.content, state,
  });

  const send = async (outgoing: Outgoing) => {
    if (!userId) return;
    haptic.tap();
    // Blocked words stop before anything is sealed, queued or sent — private and
    // group chats too, where only phones can read the text. The list is cached on
    // this phone, so the check also answers with data off.
    if (await findBlockedPhrase(outgoing.content.body)) {
      haptic.warning();
      showToast("That message uses a word the community rules block, so it was not sent.", { icon: "shield-checkmark" });
      return;
    }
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
    const job: Queued = { localId, content, upload: outgoing.upload, mentions: outgoing.mentions, replyTo: reply?.id ?? null, at: Date.now(), failed: null };
    // Written down first: leaving the chat (or the app closing) never loses it.
    await putOutbox(id, job);
    setPending((p) => [placeholderFor(job, "pending"), ...p]);
    glideTo(0);
    if (mustWait()) { queued.current.push(job); return; }
    await deliver(job);
  };

  /** "Not sent": try again, or let it go. */
  const retry = async (message: UiMessage) => {
    const localId = message.localId;
    if (!localId) return;
    const choice = await showDialog({
      title: "Message not sent",
      message: message.body ?? undefined,
      icon: "alert-circle-outline",
      actions: [{ id: "retry", label: "Try again" }, { id: "delete", label: "Delete", style: "destructive" }, { id: "cancel", label: "Cancel", style: "cancel" }],
    });
    if (choice === "delete") {
      setPending((p) => p.filter((m) => m.localId !== localId));
      await dropOutbox(id, localId);
      return;
    }
    if (choice !== "retry") return;
    const job = (await readOutbox(id)).find((item) => item.localId === localId);
    if (!job) { setPending((p) => p.filter((m) => m.localId !== localId)); return; }
    await markOutbox(id, localId, null);
    setPending((p) => p.map((m) => (m.localId === localId ? { ...m, state: "pending", body: null } : m)));
    const fresh = { ...job, failed: null };
    if (mustWait()) { queued.current.push(fresh); return; }
    await deliver(fresh);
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

  const menuActions = (m: UiMessage): MenuAction[] => {
    const own = m.sender_id === userId;
    return [
      { id: "reply", label: "Reply", icon: "arrow-undo-outline" },
      { id: "select", label: "Select", icon: "checkmark-circle-outline" },
      ...(m.content?.body ? [{ id: "copy", label: "Copy text", icon: "copy-outline" as const }, { id: "share", label: "Share", icon: "share-outline" as const }] : []),
      ...(!own && m.sender_id && chat?.kind !== "dm" && chat?.kind !== "saved" ? [{ id: "reply-private", label: "Reply privately", icon: "chatbubble-outline" as const }] : []),
      { id: "info", label: "Message info", icon: "information-circle-outline" },
      ...(m.content?.t === "sticker" && m.content.media ? [{ id: "save-sticker", label: "Add to my stickers", icon: "sparkles-outline" as const }] : []),
      { id: "forward", label: "Forward", icon: "arrow-redo-outline" },
      { id: "star", label: m.starred ? "Unstar" : "Star", icon: m.starred ? "star" : "star-outline" },
      ...(isAdmin || chat?.kind === "dm" || chat?.kind === "saved" ? [{ id: "pin", label: chat?.pins?.some((p) => p.message_id === m.id) ? "Unpin" : "Pin", icon: "pin-outline" as const }] : []),
      ...(canEdit(m) ? [{ id: "edit", label: "Edit", icon: "create-outline" as const }] : []),
      ...(!own ? [{ id: "report", label: "Report", icon: "flag-outline" as const, destructive: true }] : []),
      { id: "delete-me", label: "Delete for me", icon: "trash-outline", destructive: true },
      ...(own || isAdmin ? [{ id: "delete-all", label: "Delete for everyone", icon: "trash-bin-outline" as const, destructive: true }] : []),
    ];
  };

  /** Long-press: the Telegram-style menu (reactions above the message, actions below). */
  const actionsFor = (m: UiMessage, frame?: MenuTarget["frame"]) => {
    if (m.localId) { if (m.state === "failed") void retry(m); return; }
    if (m.deleted || m.kind === "system") return;
    haptic.tap();
    const fallback = { x: 0, y: (viewport.current || 400) / 2, width: 0, height: 60 };
    setMenu({ message: m, target: { frame: frame ?? fallback, own: m.sender_id === userId, mine: m.reactions.find((r) => r.mine)?.emoji ?? null, canReact: !disabledReasonRef.current } });
  };

  const reactTo = async (m: UiMessage, emoji: string) => {
    setMenu(null);
    try {
      const mine = m.reactions.find((r) => r.mine)?.emoji;
      await react(m.id, mine === emoji ? null : emoji);
      void refreshOne(m.id);
    } catch (error) {
      showToast(errorMessage(error));
    }
  };

  const runAction = async (m: UiMessage, choice: string) => {
    setMenu(null);
    try {
      if (choice === "reply") setReplyTo(m);
      else if (choice === "copy") { await Clipboard.setStringAsync(m.content?.body ?? ""); showToast("Copied"); }
      else if (choice === "save-sticker" && m.content?.media) { await saveReceivedSticker(m.content.media, m.content.sticker); showToast("Added to your stickers"); }
      else if (choice === "share") await Share.share({ message: m.content?.body ?? "" });
      else if (choice === "reply-private" && m.sender_id) {
        const dm = await openDm(m.sender_id);
        router.push(`/chats/${dm}` as Href);
      } else if (choice === "info") {
        void showDialog({ title: "Message info", message: messageInfo(m, chat, userId), icon: "information-circle-outline" });
      }
      else if (choice === "forward") setForwarding([m]);
      else if (choice === "select") setSelected({ [m.id]: true });
      else if (choice === "star") { await star(m.id, !m.starred); void refreshOne(m.id); showToast(m.starred ? "Removed from starred" : "Starred"); }
      else if (choice === "pin") { const on = !chat?.pins?.some((p) => p.message_id === m.id); await pin(m.id, on); void info.refetch(); showToast(on ? "Pinned" : "Unpinned"); }
      else if (choice === "edit") setEditing(m);
      else if (choice === "delete-me" || choice === "delete-all") {
        const all = choice === "delete-all";
        if (!(await confirmDialog({ title: all ? "Delete for everyone?" : "Delete for you?", message: all ? "It disappears for everyone in this chat, with no trace left." : "Others can still see it.", confirmLabel: "Delete", destructive: true }))) return;
        await deleteMessage(m.id, all);
        // Gone without a trace: no "message deleted" line is left behind.
        setMessages((current) => current.filter((x) => x.id !== m.id));
        await forget(id, [m.id]);
        void client.invalidateQueries({ queryKey: INBOX_KEY });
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

  // ---- Select mode: bulk delete, forward, copy and star -------------------------
  const pickedMessages = (): UiMessage[] =>
    // Oldest first, so copies and forwards read in the order they were sent.
    messages.filter((m) => selected[m.id]).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const toggleSelect = (m: UiMessage) => {
    if (m.localId || m.deleted || m.kind === "system") return;
    haptic.select();
    setSelected((current) => {
      const next = { ...current };
      if (next[m.id]) delete next[m.id]; else next[m.id] = true;
      return next;
    });
  };
  const clearSelection = () => setSelected({});
  const selectAll = () => {
    haptic.select();
    const all: Record<string, true> = {};
    for (const m of shown) if (!m.localId && !m.deleted && m.kind !== "system") all[m.id] = true;
    setSelected(all);
  };
  const copySelected = async () => {
    const picked = pickedMessages().filter((m) => m.content?.body);
    if (!picked.length) { showToast("Nothing to copy: the selected messages have no text."); return; }
    const many = picked.length > 1;
    const text = picked.map((m) => {
      if (!many) return m.content?.body ?? "";
      const who = m.sender_id === userId ? "You" : m.sender?.display_name ?? "Member";
      return `[${new Date(m.created_at).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "short", timeStyle: "short" })}] ${who}: ${m.content?.body ?? ""}`;
    }).join("\n");
    await Clipboard.setStringAsync(text);
    showToast(many ? `Copied ${picked.length} messages` : "Copied");
    clearSelection();
  };
  const starSelected = async () => {
    const picked = pickedMessages();
    const on = picked.some((m) => !m.starred);
    try {
      for (const m of picked) if (Boolean(m.starred) !== on) await star(m.id, on);
      setMessages((current) => current.map((m) => (selected[m.id] ? { ...m, starred: on } : m)));
      showToast(on ? `Starred ${picked.length}` : `Removed ${picked.length} from starred`);
      clearSelection();
    } catch (error) {
      showToast(errorMessage(error));
    }
  };
  const forwardSelected = () => {
    const picked = pickedMessages().filter((m) => m.content);
    if (!picked.length) return;
    setForwarding(picked);
    clearSelection();
  };
  const deleteSelected = async () => {
    const picked = pickedMessages();
    if (!picked.length) return;
    const everyoneAllowed = picked.every((m) => m.sender_id === userId) || isAdmin;
    const n = picked.length;
    const choice = await showDialog({
      title: n === 1 ? "Delete message?" : `Delete ${n} messages?`,
      message: everyoneAllowed ? "\"Delete for everyone\" removes them for everyone in this chat, with no trace left." : "They are removed from this chat on your phones. Others can still see them.",
      icon: "trash-outline",
      actions: [
        ...(everyoneAllowed ? [{ id: "all", label: "Delete for everyone", style: "destructive" as const }] : []),
        { id: "me", label: "Delete for me", style: "destructive" },
        { id: "cancel", label: "Cancel", style: "cancel" },
      ],
    });
    if (choice !== "all" && choice !== "me") return;
    try {
      const ids = picked.map((m) => m.id);
      for (let i = 0; i < ids.length; i += 200) await deleteMessages(ids.slice(i, i + 200), choice === "all");
      const gone = new Set(ids);
      setMessages((current) => current.filter((m) => !gone.has(m.id)));
      await forget(id, ids);
      void client.invalidateQueries({ queryKey: INBOX_KEY });
      showToast(n === 1 ? "Deleted" : `Deleted ${n} messages`);
      clearSelection();
    } catch (error) {
      showToast(errorMessage(error));
    }
  };

  // ---- The chat menu (⋮): select, jump to date, unread, clear, delete -------------
  const friends = useQuery({ queryKey: ["chat", "friends"], queryFn: friendsList, enabled: chat?.kind === "dm", staleTime: 60_000 });
  const peerIsFriend = Boolean(chat?.kind === "dm" && chat.peer && (friends.data ?? []).some((f) => f.user_id === chat.peer!.user_id));
  const jumpToDate = async () => {
    // Days with messages on this phone, newest first; older days appear as you scroll up.
    const days: { key: string; label: string; first: string }[] = [];
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i]!;
      if (m.deleted || m.kind === "system") continue;
      const key = lagosDay(m.created_at);
      if (!days.some((d) => d.key === key)) days.push({ key, label: dayLabel(m.created_at), first: m.id });
    }
    days.reverse();
    if (!days.length) { showToast("No messages to jump to yet."); return; }
    const pick = await showDialog({
      title: "Jump to date",
      message: hasOlder ? "Days loaded on this phone. Scroll up to load earlier days." : undefined,
      icon: "calendar-outline",
      actions: [...days.slice(0, 10).map((d) => ({ id: d.first, label: d.label })), { id: "cancel", label: "Cancel", style: "cancel" as const }],
    });
    if (pick && pick !== "cancel") jumpToMessage(pick);
  };
  const chatMenu = async () => {
    if (!chat) return;
    const dmLike = chat.kind === "dm" || chat.kind === "saved";
    const pick = await showDialog({
      title: title,
      icon: "ellipsis-horizontal-circle-outline",
      actions: [
        { id: "select", label: "Select messages" },
        { id: "date", label: "Jump to date" },
        ...(chat.kind !== "saved" ? [{ id: "unread", label: "Mark as unread" }] : []),
        { id: "info", label: chat.kind === "dm" ? "Contact info" : "Chat info" },
        ...(peerIsFriend ? [{ id: "unfriend", label: "Remove from friends", style: "destructive" as const }] : []),
        { id: "clear", label: "Clear chat", style: "destructive" },
        ...(dmLike ? [{ id: "delete", label: "Delete chat", style: "destructive" as const }] : []),
        { id: "cancel", label: "Cancel", style: "cancel" },
      ],
    });
    try {
      if (pick === "select") {
        const newest = shown.find((m) => !m.localId && !m.deleted && m.kind !== "system");
        if (newest) setSelected({ [newest.id]: true });
        showToast("Tap messages to select them", { icon: "checkmark-circle-outline" });
      } else if (pick === "date") await jumpToDate();
      else if (pick === "unread") {
        await markUnread(id);
        void client.invalidateQueries({ queryKey: INBOX_KEY });
        void client.invalidateQueries({ queryKey: UNREAD_KEY });
        showToast("Marked as unread");
        goBack();
      } else if (pick === "info") router.push(`/chat-info/${id}` as Href);
      else if (pick === "unfriend" && chat.peer) {
        if (!(await confirmDialog({ title: `Remove ${title} from friends?`, message: "You stop following each other. This chat stays, and you can still message each other unless you block them.", confirmLabel: "Remove", destructive: true }))) return;
        await removeFriend(chat.peer.user_id);
        void friends.refetch();
        showToast(`${title} removed from friends`);
      } else if (pick === "clear") {
        if (!(await confirmDialog({ title: "Clear this chat?", message: "Every message so far is removed from this chat on all your phones. Others in the chat still have theirs.", confirmLabel: "Clear chat", destructive: true }))) return;
        await clearChat(id);
        setMessages([]);
        setHasOlder(false);
        // Nothing of it stays on this phone either (saved copy and decrypted texts).
        dropConversation(id);
        void client.invalidateQueries({ queryKey: INBOX_KEY });
        showToast("Chat cleared");
      } else if (pick === "delete") {
        if (!(await confirmDialog({ title: "Delete this chat?", message: "Its messages are removed on all your phones and it leaves your chat list. It comes back if a new message arrives.", confirmLabel: "Delete chat", destructive: true }))) return;
        await deleteChat(id);
        dropConversation(id);
        void client.invalidateQueries({ queryKey: INBOX_KEY });
        showToast("Chat deleted");
        router.replace("/(tabs)/square" as Href);
      }
    } catch (error) {
      showToast(errorMessage(error));
    }
  };
  // Android back closes select mode first.
  useEffect(() => {
    if (!selecting) return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { setSelected({}); return true; });
    return () => sub.remove();
  }, [selecting]);

  // Deleted for everyone: gone without a trace (and replies stop quoting it).
  const deletedIds = useMemo(() => new Set(messages.filter((m) => m.deleted).map((m) => m.id)), [messages]);
  const shown = useMemo(() => {
    // A message the server already has (the live update can beat the send reply) shows once.
    const arrived = new Set(messages.map((m) => m.client_id).filter(Boolean));
    const waiting = arrived.size ? pending.filter((m) => !m.localId || !arrived.has(clientUuid(m.localId))) : pending;
    // A message this phone can't read yet (sent from an old app with no cloud copy) is left out
    // quietly: it appears by itself once it arrives, never as a "waiting" bubble (T135).
    const all = [...waiting, ...messages.filter((m) => !m.deleted && !(m.state === "locked" && chat?.e2ee))];
    if (!searching || needle.trim().length < 2) return all;
    const q = needle.trim().toLowerCase();
    return all.filter((m) => [m.content?.body, m.content?.media?.name, m.content?.poll?.question].filter(Boolean).join(" ").toLowerCase().includes(q));
  }, [messages, pending, searching, needle, chat?.e2ee]);

  const rows = useMemo(() => {
    const out: Row[] = [];
    // "New messages": above the ones from others that were unread when the chat opened.
    let othersSeen = 0;
    const divide = unreadAtOpen > 0 && !(searching && needle.trim().length >= 2);
    shown.forEach((message, index) => {
      out.push({ kind: "msg", key: message.id, message });
      if (divide && !message.localId && message.sender_id !== userId) {
        othersSeen += 1;
        if (othersSeen === unreadAtOpen) out.push({ kind: "unread", key: "unread-divider", label: unreadAtOpen === 1 ? "1 new message" : `${unreadAtOpen} new messages` });
      }
      const next = shown[index + 1];
      if (!next || lagosDay(next.created_at) !== lagosDay(message.created_at)) out.push({ kind: "day", key: `day-${lagosDay(message.created_at)}`, label: dayLabel(message.created_at) });
    });
    return out;
  }, [shown, unreadAtOpen, searching, needle, userId]);

  // New messages from others while you're reading older ones: counted on the jump button.
  const newestId = messages.find((m) => !m.deleted)?.id;
  const lastNewest = useRef(newestId);
  useEffect(() => {
    if (newestId && lastNewest.current && newestId !== lastNewest.current && awayFromLatest && messages[0]?.sender_id !== userId) setUnseen((n) => n + 1);
    lastNewest.current = newestId;
  }, [newestId]); // eslint-disable-line react-hooks/exhaustive-deps

  const jumpToLatest = () => {
    haptic.tap();
    setUnseen(0);
    glideTo(0);
  };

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
  // Like Telegram / iMessage: the connection state replaces the line under the name while it matters.
  const networkLine = offline ? "Waiting for network…" : connection === "connecting" || slow ? "Connecting…" : null;
  const subtitle = networkLine ?? (typingNames.length
    ? `${typingNames.slice(0, 2).join(", ")} ${typingNames.length === 1 ? "is" : "are"} typing…`
    : chat?.kind === "dm" ? lastSeen(chat.peer?.last_seen_at, now) ?? (chat.e2ee ? "Encrypted chat" : "")
    : chat?.kind === "saved" ? "Only you can see this"
    : chat ? `${chat.members_count} ${chat.members_count === 1 ? "member" : "members"}${chat.disappearing_seconds ? " · disappearing on" : ""}` : "");

  const disabledReason = !chat ? null
    : chat.disabled ? `This group was disabled by Epe Lawa${chat.disabled_reason ? `: ${chat.disabled_reason}` : "."}`
    : chat.e2ee && !device.approved ? chatErrorText("device_pending")
    : chat.kind === "dm" && chat.peer?.send_block ? chatErrorText(chat.peer.send_block)
    : chat.locked && !chat.me?.staff ? chatErrorText("locked")
    : (chat.kind === "channel" || chat.post_policy === "admins") && !isAdmin ? "Only admins can send messages here."
    : chat.me?.post_muted_until && new Date(chat.me.post_muted_until).getTime() > now ? chatErrorText("chat_muted")
    : null;
  disabledReasonRef.current = disabledReason;

  const changed = chat?.kind === "dm" && chat.peer ? identityChangedAt(chat.peer.user_id) : null;
  // Only shown when there is nothing else on screen; with cached messages the banner says it instead.
  // Offline with nothing saved on this phone: a calm note, never an error with Retry (that looped).
  const waitingOffline = !loaded && waiting;
  const blockingError = loaded || waitingOffline ? null : loadError ?? (info.isError && !info.isFetching && !chat ? info.error : null) ?? (device.failed && chat?.e2ee ? device.failed : null);
  const pins = chat?.pins ?? [];
  const pinShown = pins.length ? pins[pinIndex % pins.length] : null;
  const pinText = pinShown ? (pinShown.body ?? previewOf(messages.find((m) => m.id === pinShown.message_id)?.content ?? null, chat?.e2ee ? "e2ee" : undefined)) : "";

  return (
    <View ref={screenRef} style={styles.screen}>
      {selecting ? (
        <View style={[styles.header, { paddingTop: insets.top + 4 + HEADER_NUDGE }]} accessibilityLabel={`${selectedCount} selected`}>
          <Pressable onPress={clearSelection} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Cancel selection"><Ionicons name="close" size={24} color={colors.white} /></Pressable>
          <AppText variant="subtitle" tone="inverse" numberOfLines={1} style={styles.flex} accessibilityLiveRegion="polite">{selectedCount} selected</AppText>
          <Pressable onPress={selectAll} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Select all"><Ionicons name="checkmark-done-outline" size={22} color={colors.white} /></Pressable>
          <Pressable onPress={() => void copySelected()} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Copy selected"><Ionicons name="copy-outline" size={21} color={colors.white} /></Pressable>
          <Pressable onPress={() => void starSelected()} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Star selected"><Ionicons name="star-outline" size={21} color={colors.white} /></Pressable>
          <Pressable onPress={forwardSelected} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Forward selected"><Ionicons name="arrow-redo-outline" size={22} color={colors.white} /></Pressable>
          <Pressable onPress={() => void deleteSelected()} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Delete selected"><Ionicons name="trash-outline" size={21} color={colors.white} /></Pressable>
        </View>
      ) : (
      <View style={[styles.header, { paddingTop: insets.top + 4 + HEADER_NUDGE }]}>
        <Pressable onPress={goBack} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Back"><Ionicons name="arrow-back" size={24} color={colors.white} /></Pressable>
        {searching ? (
          <TextInput value={needle} onChangeText={setNeedle} autoFocus placeholder="Search in this chat" placeholderTextColor={colors.silver} style={styles.search} accessibilityLabel="Search in this chat" />
        ) : (
          <Pressable onPress={() => router.push(`/chat-info/${id}` as Href)} style={styles.headerMain} accessibilityRole="button" accessibilityLabel={`${title}. Chat info`}>
            {chat ? <ChatAvatar kind={chat.kind} title={title} photoKey={chat.kind === "dm" ? chat.peer?.avatar_key ?? null : chat.photo_key} size={38} /> : null}
            <View style={styles.flex}>
              <AppText variant="subtitle" tone="inverse" numberOfLines={1}>{title}</AppText>
              {subtitle ? (
                <View style={styles.subtitleRow} accessibilityLiveRegion={networkLine ? "polite" : undefined}>
                  {networkLine ? <ActivityIndicator size="small" color={colors.silver} style={styles.subtitleSpinner} /> : null}
                  <AppText variant="caption" tone="inverseMuted" numberOfLines={1} style={styles.flex}>{subtitle}</AppText>
                </View>
              ) : null}
            </View>
          </Pressable>
        )}
        {/* Refresh lives at the top (the old pull-to-refresh sat at the bottom of the inverted list, next to the composer). */}
        {!searching ? (
          <Pressable onPress={pullToRefresh} disabled={refreshing} style={styles.headerButton} accessibilityRole="button" accessibilityLabel={refreshing ? "Refreshing messages" : "Refresh messages"} accessibilityState={{ busy: refreshing }}>
            {refreshing ? <ActivityIndicator size="small" color={colors.white} /> : <Ionicons name="refresh" size={22} color={colors.white} />}
          </Pressable>
        ) : null}
        <Pressable onPress={() => { setSearching(!searching); setNeedle(""); }} style={styles.headerButton} accessibilityRole="button" accessibilityLabel={searching ? "Close search" : "Search in this chat"}>
          <Ionicons name={searching ? "close" : "search"} size={22} color={colors.white} />
        </Pressable>
        {!searching && chat ? (
          <Pressable onPress={() => void chatMenu()} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="More options: select, jump to date, mark unread, clear or delete chat">
            <Ionicons name="ellipsis-vertical" size={20} color={colors.white} />
          </Pressable>
        ) : null}
      </View>
      )}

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

      {/* Messages fill everything between the header and the bar; the bar sits on the bottom edge and rises only with the keyboard. */}
      <View style={styles.flex}>
        {blockingError ? (
          <ErrorState error={blockingError} title="Couldn't load messages" note={errorCopy(blockingError).note} retryLabel="Retry" onRetry={retryLoad} />
        ) : waitingOffline && snapshotChecked ? (
          <View style={[styles.flex, styles.offlineNote]} accessibilityLiveRegion="polite">
            <Ionicons name="cloud-offline-outline" size={28} color={colors.silver} />
            <AppText variant="body" style={[styles.center, styles.bold]}>{offline ? "You're offline" : "Connecting…"}</AppText>
            <AppText variant="small" tone="soft" style={styles.center}>Messages will appear when you're back online. Anything you send now goes out then.</AppText>
          </View>
        ) : !loaded && !snapshotChecked ? (
          // Looking for this chat's saved copy (a moment at most): a plain area, never a loading screen.
          <View style={styles.flex} pointerEvents="none" />
        ) : !loaded ? (
          // A chat never opened on this phone. Plain views only: nothing here can catch a tap meant for the header or the composer.
          <View style={[styles.flex, styles.pad]} pointerEvents="none" accessibilityLabel="Loading messages">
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
            onScroll={(event) => {
              const y = event.nativeEvent.contentOffset.y;
              scrollY.current = y;
              const away = y > JUMP_AFTER;
              if (away !== awayRef.current) {
                awayRef.current = away;
                setAwayFromLatest(away);
                if (!away) setUnseen(0);
              }
              // Pulling past the oldest message (the top of the chat) loads earlier ones.
              if (y > contentHeight.current - viewport.current + 48) void loadOlder();
            }}
            onScrollBeginDrag={() => stopGlide.current?.()}
            onLayout={(event) => { viewport.current = event.nativeEvent.layout.height; }}
            onContentSizeChange={(_width, height) => { contentHeight.current = height; }}
            // The top of the chat: earlier messages load as you reach it (with a spinner), or tap.
            ListFooterComponent={hasOlder && messages.length ? (
              <OlderMessages busy={olderBusy} failed={olderFailed} offline={offline} onLoad={() => void loadOlder(true)} />
            ) : chat ? <ChatIntro chat={chat} title={title} /> : undefined}
            renderItem={({ item, index }) => {
              if (item.kind === "day") return <AppText variant="caption" style={styles.day}>{item.label}</AppText>;
              if (item.kind === "unread") {
                return (
                  <View style={styles.unreadLine} accessibilityRole="text" accessibilityLabel={item.label}>
                    <View style={styles.unreadRule} />
                    <AppText variant="caption" style={styles.unreadText}>{item.label}</AppText>
                    <View style={styles.unreadRule} />
                  </View>
                );
              }
              const m = item.message;
              // The list is inverted: index - 1 is the message drawn below this one, index + 1 the one above.
              const below = rows[index - 1];
              const above = rows[index + 1];
              const grouped = below?.kind === "msg" && below.message.sender_id === m.sender_id;
              const continues = above?.kind === "msg" && above.message.sender_id === m.sender_id;
              // Groups and rooms: other people's photo beside their messages (on the last of a run,
              // like Telegram) and their name on the first one.
              const fromOthers = chat?.kind !== "dm" && chat?.kind !== "saved" && m.sender_id !== userId && m.kind !== "system";
              const bubble = (
                <Bubble
                  message={m}
                  own={m.sender_id === userId}
                  showSender={fromOthers && !continues}
                  avatar={fromOthers ? (grouped ? "space" : "show") : undefined}
                  tick={tick(m)}
                  e2ee={Boolean(chat?.e2ee)}
                  replyGone={Boolean(m.content?.reply && deletedIds.has(m.content.reply.id))}
                  onLongPress={(frame) => actionsFor(m, frame)}
                  onOpenMedia={(uri, video) => setViewer({ uri, video })}
                  onVote={(options) => void vote(m.id, options).then(() => refreshOne(m.id)).catch((e: unknown) => showToast(errorMessage(e)))}
                  onReplyPress={jumpToMessage}
                  onReact={(emoji) => void react(m.id, m.reactions.find((r) => r.mine)?.emoji === emoji ? null : emoji).then(() => refreshOne(m.id)).catch(() => undefined)}
                  onCancelUpload={cancelUpload}
                />
              );
              if (!selecting) return bubble;
              // Select mode: a tap anywhere on the row picks or unpicks it (links and media stay inert).
              const on = Boolean(selected[m.id]);
              const pickable = !m.localId && m.kind !== "system";
              return (
                <Pressable
                  onPress={() => toggleSelect(m)}
                  onLongPress={() => toggleSelect(m)}
                  disabled={!pickable}
                  style={[styles.selectRow, on && styles.selectRowOn]}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on, disabled: !pickable }}
                  accessibilityLabel={`${m.sender_id === userId ? "Your message" : m.sender?.display_name ?? "Message"}: ${previewOf(m.content).slice(0, 80)}`}
                >
                  {pickable ? <Ionicons name={on ? "checkmark-circle" : "ellipse-outline"} size={22} color={on ? colors.royalSteel : colors.silver} /> : <View style={styles.selectSpacer} />}
                  <View style={styles.flex} pointerEvents="none">{bubble}</View>
                </Pressable>
              );
            }}
          />
          {awayFromLatest ? (
            <Pressable onPress={jumpToLatest} style={({ pressed }) => [styles.jump, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={unseen ? `${unseen} new ${unseen === 1 ? "message" : "messages"}. Jump to latest` : "Jump to latest"}>
              <Ionicons name="chevron-down" size={24} color={colors.royalSteel} />
              {unseen ? <View style={styles.jumpBadge}><AppText variant="caption" tone="inverse" fixedSize style={styles.bold}>{unseen > 99 ? "99+" : unseen}</AppText></View> : null}
            </Pressable>
          ) : null}
          </Animated.View>
        )}
        <Composer
          disabledReason={disabledReason}
          replyLabel={replyTo ? `Replying to ${replyTo.sender_id === userId ? "yourself" : replyTo.sender?.display_name ?? "message"}: ${previewOf(replyTo.content).slice(0, 80)}` : null}
          editing={Boolean(editing)}
          initialText={editing?.content?.body}
          members={chat?.members ?? []}
          myId={userId ?? ""}
          // @all: everyone in a group; in open rooms only admins can call everyone.
          allowEveryone={chat?.kind === "group" || ((chat?.kind === "general" || chat?.kind === "channel") && isAdmin)}
          expandEveryone={Boolean(chat?.e2ee)}
          allowPolls={chat?.kind !== "dm"}
          onCancelContext={() => { setReplyTo(null); setEditing(null); }}
          onSend={(outgoing) => void send(outgoing)}
          onTyping={() => { if (privacy.data?.typing !== false) sendSignal("typing", { user_id: userId, name: myName }); }}
          draftKey={id}
          keyboardOpen={keyboard.open}
        />
        <Animated.View style={{ height: keyboard.inset }} />
      </View>

      <MessageMenu
        target={menu?.target ?? null}
        actions={menu ? menuActions(menu.message) : []}
        preview={menu ? (
          <Bubble
            message={menu.message}
            own={menu.message.sender_id === userId}
            showSender={false}
            tick={tick(menu.message)}
            e2ee={Boolean(chat?.e2ee)}
            replyGone={Boolean(menu.message.content?.reply && deletedIds.has(menu.message.content.reply.id))}
            onLongPress={() => undefined}
            onOpenMedia={() => undefined}
            onVote={() => undefined}
            onReplyPress={() => undefined}
            onReact={() => undefined}
          />
        ) : null}
        onReact={(emoji) => { if (menu) void reactTo(menu.message, emoji); }}
        onAction={(action) => { if (menu) void runAction(menu.message, action); }}
        onClose={() => setMenu(null)}
      />
      <MediaViewer item={viewer} onClose={() => setViewer(null)} />
      <ForwardSheet messages={forwarding} onClose={() => setForwarding(null)} userId={userId} />
    </View>
  );
}

function ChatIntro({ chat, title }: { chat: ChatInfo; title: string }) {
  const note = chat.kind === "saved" ? "Keep notes, links and files here. Encrypted between your devices, and Epe Lawa holds this chat's history key so your notes restore on a new phone."
    : chat.e2ee ? "Messages in this chat are encrypted. Epe Lawa holds this chat's history key so it can restore your messages on a new phone, which means Epe Lawa can access them."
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

/** The top of a long chat: earlier messages load here. */
function OlderMessages({ busy, failed, offline, onLoad }: { busy: boolean; failed: boolean; offline: boolean; onLoad: () => void }) {
  if (offline) {
    return (
      <View style={styles.older}>
        <Ionicons name="cloud-offline-outline" size={14} color={colors.silver} />
        <AppText variant="caption">Earlier messages load when you're back online</AppText>
      </View>
    );
  }
  if (busy) {
    return (
      <View style={styles.older} accessibilityLiveRegion="polite" accessibilityLabel="Loading earlier messages">
        <ActivityIndicator color={colors.royalSteel} />
        <AppText variant="caption">Loading earlier messages…</AppText>
      </View>
    );
  }
  return (
    <Pressable onPress={onLoad} style={({ pressed }) => [styles.older, styles.olderButton, pressed && styles.pressed]} accessibilityRole="button">
      <Ionicons name={failed ? "refresh" : "arrow-up"} size={14} color={colors.royalSteel} />
      <AppText variant="caption" tone="accent" style={styles.bold}>{failed ? "Couldn't load earlier messages. Tap to try again" : "Load earlier messages"}</AppText>
    </Pressable>
  );
}

function Bubble({ message: m, own, showSender, avatar, tick, e2ee, replyGone = false, onLongPress, onOpenMedia, onVote, onReplyPress, onReact, onCancelUpload }: {
  message: UiMessage; own: boolean; showSender: boolean; avatar?: "show" | "space"; tick: ReturnType<() => "pending" | "failed" | "sent" | "delivered" | "read" | null>; e2ee: boolean; replyGone?: boolean;
  onCancelUpload?: (localId: string) => void;
  onLongPress: (frame?: MenuTarget["frame"]) => void; onOpenMedia: (uri: string, video: boolean) => void; onVote: (options: number[]) => void; onReplyPress: (id: string) => void; onReact: (emoji: string) => void;
}) {
  const router = useRouter();
  const bubbleRef = useRef<ComponentRef<typeof Pressable>>(null);
  const lastTap = useRef(0);
  if (m.kind === "system") return <AppText variant="caption" style={styles.system}>{m.content?.body ?? m.body}</AppText>;
  const c = m.content;
  const deleted = m.deleted;
  const locked = m.state === "locked";
  const failed = m.state === "failed";
  const emojiCount = c?.t === "text" && !deleted && !locked && !c.reply && !c.link ? emojiOnlyCount(c.body) : 0;
  // Stickers and emoji-only messages stand on their own, without a bubble.
  const sticker = (c?.t === "sticker" || emojiCount > 0) && !deleted && !locked;
  // Where the message sits on screen, so the menu opens around it.
  const press = () => {
    const node = bubbleRef.current as unknown as { measureInWindow?: (cb: (x: number, y: number, width: number, height: number) => void) => void } | null;
    if (failed || !node?.measureInWindow) { onLongPress(); return; }
    node.measureInWindow((x, y, width, height) => onLongPress(height > 0 ? { x, y, width, height } : undefined));
  };
  // Double-tap a message to ❤️ it (again to take it back), like Telegram and Instagram.
  const canQuickReact = !m.localId && !deleted && !locked && m.kind !== "system";
  const doubleTap = () => {
    const now = Date.now();
    if (now - lastTap.current < 300) {
      lastTap.current = 0;
      haptic.tap();
      onReact("❤️");
    } else lastTap.current = now;
  };
  const senderName = m.as_org ? "Epe Lawa" : m.sender?.display_name ?? "Member";
  const openSender = () => { if (!m.as_org && m.sender?.handle) router.push(`/member/${m.sender.handle}` as Href); };
  const column = (
    <View style={[styles.bubbleWrap, own ? styles.right : styles.left, avatar && styles.besideAvatar]}>
      {showSender ? (
        <Pressable onPress={openSender} style={styles.senderRow} accessibilityRole="link">
          {avatar ? null : <Avatar name={senderName} uri={m.as_org ? null : publicMediaUrl(m.sender?.avatar_key)} size={20} />}
          <AppText variant="caption" tone="accent" style={styles.bold}>{senderName}</AppText>
          {m.sender?.verified || m.as_org ? <Ionicons name="checkmark-circle" size={12} color={colors.cobalt} /> : null}
        </Pressable>
      ) : null}
      <Pressable ref={bubbleRef} onLongPress={press} onPress={failed ? press : canQuickReact ? doubleTap : undefined} delayLongPress={300} accessibilityHint={failed ? "Tap to retry" : canQuickReact ? "Double-tap to like. Long-press for options" : "Long-press for options"}
        style={[styles.bubble, sticker ? styles.stickerBubble : own ? styles.own : styles.other, (deleted || locked) && styles.muted]}>
        {m.forwarded ? <AppText variant="caption" tone={own ? "inverseMuted" : "muted"} style={styles.italic}>Forwarded</AppText> : null}
        {c?.reply && !replyGone ? (
          <Pressable onPress={() => onReplyPress(c.reply!.id)} style={[styles.quote, own && styles.quoteOwn]} accessibilityRole="button" accessibilityLabel={`Reply to ${c.reply.preview}`}>
            {c.reply.sender ? <AppText variant="caption" tone={own ? "inverse" : "accent"} style={styles.bold}>{c.reply.sender}</AppText> : null}
            <AppText variant="caption" tone={own ? "inverseMuted" : "muted"} numberOfLines={2}>{c.reply.preview}</AppText>
          </Pressable>
        ) : null}
        {deleted ? null
          : locked ? (
            <View style={styles.lockedRow} accessibilityLiveRegion="polite">
              <Ionicons name={e2ee ? "hourglass-outline" : "alert-circle-outline"} size={14} color={own ? colors.iceBlue : colors.inkMuted} />
              <AppText variant="small" tone={own ? "inverseMuted" : "muted"} style={[styles.italic, styles.flexShrink]}>
                {e2ee ? "Loading this message…" : "Message not available"}
              </AppText>
            </View>
          ) : c ? (
            <View style={styles.parts}>
              {c.t === "image" && c.media ? <ImagePart media={c.media} onOpen={(uri) => onOpenMedia(uri, false)} /> : null}
              {c.t === "video" && c.media ? <VideoPart media={c.media} onOpen={(uri) => onOpenMedia(uri, true)} /> : null}
              {c.t === "voice" && c.media ? <VoicePart media={c.media} own={own} at={m.created_at} /> : null}
              {c.t === "document" && c.media ? <DocumentPart media={c.media} own={own} /> : null}
              {c.t === "location" && c.location ? <LocationPart location={c.location} own={own} /> : null}
              {c.t === "poll" && c.poll ? <PollPart poll={c.poll} results={m.poll} own={own} onVote={onVote} /> : null}
              {c.t === "share" && c.share ? <LinkCard link={c.share} own={own} /> : null}
              {c.t === "sticker" && c.media ? <StickerPart media={c.media} video={Boolean(c.sticker?.video)} /> : null}
              {c.t === "sticker" && !c.media && m.state === "pending" ? <View style={styles.stickerPending}><ActivityIndicator color={colors.silver} /></View> : null}
              {c.body && emojiCount ? <BigEmoji text={c.body} count={emojiCount} fresh={Date.now() - Date.parse(m.created_at) < 15_000} /> : null}
              {c.body && !emojiCount ? <RichText text={c.body} own={own} /> : null}
              {c.link ? <LinkCard link={c.link} own={own} /> : null}
              {!c.media && (c.t === "image" || c.t === "video" || c.t === "voice" || c.t === "document") && m.state === "pending" && m.localId ? <UploadStatus localId={m.localId} own={own} onCancel={onCancelUpload ? () => onCancelUpload(m.localId!) : undefined} /> : null}
            </View>
          ) : null}
        {failed ? <AppText variant="caption" tone={own ? "inverse" : "danger"}>{m.body ?? "Not sent."} Tap to retry.</AppText> : null}
        <View style={[styles.meta, sticker && styles.stickerMeta]}>
          {m.starred ? <Ionicons name="star" size={11} color={own && !sticker ? colors.white : colors.warning} /> : null}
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
  if (!avatar) return column;
  return (
    <View style={styles.withAvatar}>
      {avatar === "show" ? (
        <Pressable onPress={openSender} hitSlop={6} accessibilityRole="link" accessibilityLabel={`${senderName}, open profile`}>
          {m.as_org
            ? <ChatAvatar kind="general" title="Epe Lawa" photoKey={null} size={AVATAR_SIZE} />
            : <Avatar name={senderName} uri={publicMediaUrl(m.sender?.avatar_key)} size={AVATAR_SIZE} />}
        </Pressable>
      ) : <View style={styles.avatarSpace} />}
      {column}
    </View>
  );
}

/** Other people's photo beside their messages in groups. */
const AVATAR_SIZE = 30;

function TickIcon({ tick }: { tick: "pending" | "failed" | "sent" | "delivered" | "read" }) {
  const map = { pending: "time-outline", failed: "alert-circle", sent: "checkmark", delivered: "checkmark-done", read: "checkmark-done" } as const;
  const label = { pending: "Sending", failed: "Not sent", sent: "Sent", delivered: "Delivered", read: "Read" }[tick];
  return <Ionicons name={map[tick]} size={14} color={tick === "read" ? colors.iceBlue : tick === "failed" ? colors.white : "rgba(255,255,255,0.75)"} accessibilityLabel={label} />;
}

/** Forward one message or several (select mode), oldest first, to one chat. */
function ForwardSheet({ messages, onClose, userId }: { messages: UiMessage[] | null; onClose: () => void; userId: string | null }) {
  const open = Boolean(messages?.length);
  const inbox = useQuery({ queryKey: [...INBOX_KEY, "forward"], queryFn: fetchInbox, enabled: open });
  const [busy, setBusy] = useState<string | null>(null);
  const forward = async (target: InboxRow) => {
    const items = (messages ?? []).filter((m) => m.content);
    if (!items.length || !userId) return;
    setBusy(target.id);
    try {
      const info = await fetchInfo(target.id);
      if (!info) throw new AppError("not_found", "chat_forward");
      for (const message of items) {
        const { reply: _reply, ...content } = message.content!;
        void _reply;
        const result = await sendContent(userId, info, content, { forwarded: true });
        await remember(target.id, result.id, content);
      }
      showToast(items.length > 1 ? `Forwarded ${items.length} messages to ${target.title}` : `Forwarded to ${target.title}`);
      onClose();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Sheet visible={open} onClose={onClose} title={messages && messages.length > 1 ? `Forward ${messages.length} messages to` : "Forward to"}>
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
  flexShrink: { flexShrink: 1 },
  center: { textAlign: "center" },
  pressed: { opacity: 0.75 },
  pad: { padding: spacing.lg, gap: spacing.md },
  unreadLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  unreadRule: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.accentFill },
  unreadText: { color: colors.royalSteel, fontWeight: "700" },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.xs, backgroundColor: colors.navy, paddingHorizontal: spacing.xs, paddingBottom: spacing.sm },
  headerButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  selectRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs, paddingLeft: spacing.sm },
  selectRowOn: { backgroundColor: colors.mist },
  selectSpacer: { width: 22 },
  headerMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
  search: { flex: 1, height: 40, borderRadius: radius.pill, backgroundColor: "rgba(255,255,255,0.14)", color: colors.white, paddingHorizontal: spacing.md, fontSize: 15 },
  pinBar: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, minHeight: 44, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  notice: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: colors.mist },
  listContent: { paddingHorizontal: spacing.md, paddingVertical: spacing.md, gap: 4 },
  day: { alignSelf: "center", marginVertical: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: colors.mist, overflow: "hidden" },
  system: { alignSelf: "center", textAlign: "center", marginVertical: 4, maxWidth: "85%" },
  intro: { alignItems: "center", gap: spacing.xs, paddingVertical: spacing.xl, paddingHorizontal: spacing.lg },
  introNote: { flexDirection: "row", gap: 6, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.mist, alignItems: "flex-start", marginTop: spacing.sm },
  bubbleWrap: { maxWidth: "84%", gap: 2 },
  withAvatar: { flexDirection: "row", alignItems: "flex-end", gap: 6, alignSelf: "flex-start", maxWidth: "90%" },
  besideAvatar: { maxWidth: "100%", flexShrink: 1 },
  avatarSpace: { width: 30 },
  left: { alignSelf: "flex-start" },
  right: { alignSelf: "flex-end" },
  senderRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.sm, marginLeft: 2 },
  bubble: { borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: 4 },
  own: { backgroundColor: colors.accentFill, borderBottomRightRadius: 6 },
  other: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline, borderBottomLeftRadius: 6 },
  muted: { backgroundColor: colors.mist, borderWidth: 0 },
  parts: { gap: 6 },
  quote: { borderLeftWidth: 3, borderLeftColor: colors.cobalt, paddingLeft: spacing.sm, paddingVertical: 2, backgroundColor: colors.cloud, borderRadius: 6 },
  quoteOwn: { borderLeftColor: colors.white, backgroundColor: "rgba(255,255,255,0.14)" },
  lockedRow: { flexDirection: "row", gap: 6, alignItems: "flex-start" },
  meta: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-end" },
  time: { fontSize: 11 },
  reactions: { flexDirection: "row", gap: 4, marginTop: -2 },
  reaction: { paddingHorizontal: 8, minHeight: 28, justifyContent: "center", borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.hairline },
  reactionMine: { borderColor: colors.cobalt, backgroundColor: colors.mist },
  forwardList: { paddingBottom: spacing.md },
  stickerBubble: { backgroundColor: "transparent", paddingHorizontal: 0, paddingVertical: 0 },
  stickerMeta: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.pill, backgroundColor: "rgba(10,16,35,0.45)" },
  stickerPending: { width: 150, height: 150, alignItems: "center", justifyContent: "center" },
  older: { flexDirection: "row", alignSelf: "center", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.md },
  olderButton: { paddingHorizontal: spacing.md, paddingVertical: 6, marginVertical: spacing.sm, borderRadius: radius.pill, backgroundColor: colors.mist },
  jump: {
    position: "absolute", right: spacing.md, bottom: spacing.md, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
    backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, ...shadow.raised,
  },
  jumpBadge: { position: "absolute", top: -6, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  subtitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  subtitleSpinner: { transform: [{ scale: 0.6 }], width: 12, height: 12 },
  offlineNote: { alignItems: "center", justifyContent: "center", gap: spacing.sm, paddingHorizontal: spacing.xl },
  forwardRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 52 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
