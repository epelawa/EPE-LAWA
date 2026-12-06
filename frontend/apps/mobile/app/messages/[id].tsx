import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { DETAIL_BAR_HEIGHT, DetailHeader, goBack } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { IconButton } from "../../src/components/ui/icon-button";
import { confirmDialog, showDialog, showToast } from "../../src/components/ui/dialog";
import { useAuth } from "../../src/stores/auth";
import { useAuthGate } from "../../src/lib/auth-intent";
import { publicMediaUrl } from "../../src/lib/media";
import { haptic } from "../../src/lib/haptics";
import { errorMessage } from "../../src/lib/errors";
import {
  deleteMessage, EDIT_WINDOW_MS, editMessage, fetchConversationInfo, fetchMessage, fetchMessages, fetchMessagesSince, INBOX_KEY, markConversationRead, SINCE_PAGE,
  mergeMessages, MESSAGE_BLOCK_COPY, MESSAGE_MAX, MESSAGE_PAGE, sendMessage, setConversation, UNREAD_KEY, type DirectMessage,
} from "../../src/features/community/social";
import { usePrivateTopic } from "../../src/features/community/social-live";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const dayFormat = new Intl.DateTimeFormat("en-NG", { weekday: "short", day: "numeric", month: "short", timeZone: "Africa/Lagos" });
const timeFormat = new Intl.DateTimeFormat("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });

type Row = { kind: "day"; key: string; label: string } | { kind: "msg"; key: string; message: DirectMessage };

/**
 * One private conversation. The list is inverted (newest at the bottom, where
 * the thumb is). New messages arrive over the private "dm:<id>" channel, with a
 * foreground refresh and a 20-second fallback; sending, editing and deleting go
 * through dm_* functions that re-check blocks and message settings every time.
 */
export default function ConversationScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = typeof raw === "string" && UUID.test(raw) ? raw.toLowerCase() : "";
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const gate = useAuthGate();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [hasOlder, setHasOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<DirectMessage | null>(null);
  const [sending, setSending] = useState(false);
  // Catch-up cursor: the newest message from an in-order fetch. My own send or
  // an edit (fetched one by one) does not move it, so nothing that arrived
  // just before is skipped.
  const synced = useRef<DirectMessage | null>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => { if (!userId) gate(`/messages/${id}`); }, [gate, id, userId]);

  const info = useQuery({ queryKey: ["dm-info", id, userId], queryFn: () => fetchConversationInfo(id), enabled: Boolean(id && userId), staleTime: 10_000 });

  const refreshCounts = useCallback(() => {
    void client.invalidateQueries({ queryKey: INBOX_KEY });
    void client.invalidateQueries({ queryKey: UNREAD_KEY });
  }, [client]);

  const read = useCallback(async () => {
    const through = synced.current?.id;
    if (!through) return;
    await markConversationRead(id, through);
    refreshCounts();
  }, [id, refreshCounts]);

  useEffect(() => {
    if (!id || !userId) return;
    let alive = true;
    fetchMessages(id)
      .then((page) => { if (!alive) return; synced.current = page.at(-1) ?? null; setMessages(page); setHasOlder(page.length === MESSAGE_PAGE); setLoaded(true); void read(); })
      .catch((error) => { if (alive) { setLoadError(error); setLoaded(true); } });
    return () => { alive = false; };
  }, [id, read, userId]);

  const catchUp = useCallback(async () => {
    let fromPeer = false;
    try {
      for (let page = 0; page < 5; page += 1) {
        const fresh = await fetchMessagesSince(id, synced.current?.created_at ?? null);
        if (!fresh.length) break;
        synced.current = fresh.at(-1) ?? synced.current;
        setMessages((current) => mergeMessages(current, fresh));
        if (fresh.some((message) => message.sender_id !== userId)) fromPeer = true;
        if (fresh.length < SINCE_PAGE) break;
      }
    } catch { /* next event or timer retries the rest */ }
    // Pages that did arrive are acknowledged even when a later page failed.
    if (fromPeer) void read().catch(() => undefined);
  }, [id, read, userId]);

  const refetchOne = useCallback(async (messageId: string) => {
    const message = await fetchMessage(messageId).catch(() => null);
    if (message) setMessages((current) => mergeMessages(current, [message]));
  }, []);

  usePrivateTopic(id && userId ? `dm:${id}` : null, ["message", "edit", "read"], (event, payload) => {
    if (event === "message") void catchUp();
    else if (event === "edit" && typeof payload.message_id === "string") void refetchOne(payload.message_id);
    else if (event === "read") void info.refetch();
    else { void catchUp(); void info.refetch(); }
  }, 20_000);

  const loadOlder = async () => {
    const oldest = messages[0]?.created_at;
    if (!oldest || !hasOlder) return;
    const page = await fetchMessages(id, oldest).catch(() => []);
    setHasOlder(page.length === MESSAGE_PAGE);
    setMessages((current) => mergeMessages(current, page));
  };

  const send = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      if (editing) {
        await editMessage(editing.id, body);
        await refetchOne(editing.id);
        setEditing(null);
      } else {
        const messageId = await sendMessage(id, body);
        haptic.tap();
        await refetchOne(messageId);
        refreshCounts();
      }
      setDraft("");
    } catch (error) {
      haptic.error();
      showToast(errorMessage(error), { icon: "alert-circle-outline", durationMs: 4500 });
      void info.refetch();
    } finally {
      setSending(false);
    }
  };

  const actionsFor = async (message: DirectMessage) => {
    if (message.deleted_at) return;
    const own = message.sender_id === userId;
    const canEdit = own && Date.now() - Date.parse(message.created_at) < EDIT_WINDOW_MS;
    const choice = await showDialog({
      title: own ? "Your message" : "Message",
      actions: [
        { id: "copy", label: "Copy text" },
        ...(canEdit ? [{ id: "edit", label: "Edit" }, { id: "delete", label: "Delete for both of you", style: "destructive" as const }] : []),
        { id: "cancel", label: "Cancel", style: "cancel" as const },
      ],
    });
    if (choice === "copy") { await Clipboard.setStringAsync(message.body); showToast("Copied", { icon: "copy-outline" }); }
    if (choice === "edit") { setEditing(message); setDraft(message.body); setTimeout(() => input.current?.focus(), 50); }
    if (choice === "delete") {
      const ok = await confirmDialog({ title: "Delete this message?", message: "It is removed for both of you.", confirmLabel: "Delete", destructive: true, icon: "trash-outline" });
      if (!ok) return;
      try { await deleteMessage(message.id); await refetchOne(message.id); }
      catch (error) { showToast(errorMessage(error)); }
    }
  };

  const menu = async () => {
    if (!info.data) return;
    const choice = await showDialog({
      title: info.data.peer.display_name,
      actions: [
        ...(info.data.peer.handle ? [{ id: "profile", label: "View profile" }] : []),
        { id: "mute", label: info.data.muted ? "Unmute notifications" : "Mute notifications" },
        { id: "archive", label: "Archive conversation" },
        { id: "cancel", label: "Cancel", style: "cancel" as const },
      ],
    });
    try {
      if (choice === "profile" && info.data.peer.handle) router.push(`/member/${info.data.peer.handle}` as Href);
      if (choice === "mute") { await setConversation(id, { muted: !info.data.muted }); void info.refetch(); refreshCounts(); showToast(info.data.muted ? "Notifications on" : "Muted"); }
      if (choice === "archive") { await setConversation(id, { hidden: true }); refreshCounts(); showToast("Archived. It comes back when a new message arrives."); goBack(); }
    } catch (error) {
      showToast(errorMessage(error));
    }
  };

  const rowsInverted = useMemo<Row[]>(() => {
    const out: Row[] = [];
    let lastDay = "";
    for (const message of messages) {
      const day = dayFormat.format(new Date(message.created_at));
      if (day !== lastDay) { out.push({ kind: "day", key: `day-${message.id}`, label: day }); lastDay = day; }
      out.push({ kind: "msg", key: message.id, message });
    }
    return out.reverse();
  }, [messages]);

  const peer = info.data?.peer;
  const lastOwn = [...messages].reverse().find((message) => message.sender_id === userId && !message.deleted_at);
  const seen = Boolean(lastOwn && info.data?.peer_last_read_at && info.data.peer_last_read_at >= lastOwn.created_at);
  const topPad = insets.top + DETAIL_BAR_HEIGHT;

  if (!id || info.data === null) {
    return (
      <View style={[styles.screen, { paddingTop: topPad }]}>
        <DetailHeader title="Messages" />
        <EmptyState icon="chatbubbles-outline" title="Conversation not available" note="It may have been removed, or it belongs to another account." actionLabel="Go to messages" onAction={() => router.replace("/messages" as Href)} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <DetailHeader title={peer?.display_name ?? "Conversation"} right={<IconButton icon="ellipsis-horizontal" label="Conversation options" tone="glass" onPress={() => void menu()} />} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={0}>
        {!loaded || info.isLoading ? (
          <View style={[styles.pad, { paddingTop: topPad + spacing.md }]}>{[0, 1, 2].map((i) => <SkeletonRow key={i} height={56} />)}</View>
        ) : loadError || info.isError ? (
          <View style={{ paddingTop: topPad }}><ErrorState error={loadError ?? info.error} onRetry={() => router.replace(`/messages/${id}` as Href)} /></View>
        ) : (
          <FlatList
            inverted
            data={rowsInverted}
            keyExtractor={(row) => row.key}
            contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: topPad + spacing.md, gap: 6 }}
            onEndReached={() => void loadOlder()}
            onEndReachedThreshold={0.3}
            ListHeaderComponent={seen ? <AppText variant="caption" style={styles.seen}>Seen</AppText> : undefined}
            ListFooterComponent={
              peer ? (
                <Pressable disabled={!peer.handle} onPress={() => peer.handle && router.push(`/member/${peer.handle}` as Href)} style={styles.intro} accessibilityRole="link">
                  <Avatar name={peer.display_name} uri={publicMediaUrl(peer.avatar_key)} size={64} />
                  <AppText variant="title">{peer.display_name}{peer.verified ? " ✓" : ""}</AppText>
                  {peer.handle ? <AppText variant="caption">@{peer.handle} · View profile</AppText> : null}
                  <AppText variant="caption" style={styles.center}>Messages are private between the two of you.</AppText>
                </Pressable>
              ) : undefined
            }
            renderItem={({ item }) => {
              if (item.kind === "day") return <AppText variant="caption" style={styles.day}>{item.label}</AppText>;
              const message = item.message;
              const own = message.sender_id === userId;
              return (
                <Pressable onLongPress={() => void actionsFor(message)} delayLongPress={300} accessibilityHint="Long-press for options" style={[styles.bubble, own ? styles.own : styles.other, message.deleted_at ? styles.deleted : null]}>
                  <AppText variant="body" tone={own && !message.deleted_at ? "inverse" : message.deleted_at ? "muted" : "default"} style={message.deleted_at ? styles.italic : null} selectable={!message.deleted_at}>
                    {message.deleted_at ? "Message deleted" : message.body}
                  </AppText>
                  <AppText variant="caption" tone={own && !message.deleted_at ? "inverseMuted" : "muted"} style={styles.time}>
                    {message.edited_at && !message.deleted_at ? "edited · " : ""}{timeFormat.format(new Date(message.created_at))}
                  </AppText>
                </Pressable>
              );
            }}
          />
        )}
        {info.data?.send_block ? (
          <View style={[styles.blocked, { paddingBottom: insets.bottom + spacing.md }]}>
            <Ionicons name="lock-closed-outline" size={18} color={colors.inkMuted} />
            <AppText variant="small" tone="muted" style={styles.flex}>{MESSAGE_BLOCK_COPY[info.data.send_block] ?? "You can't send messages in this conversation."}</AppText>
          </View>
        ) : (
          <View style={[styles.composer, { paddingBottom: insets.bottom + spacing.sm }]}>
            {editing ? (
              <View style={styles.editing}>
                <Ionicons name="create-outline" size={16} color={colors.royalSteel} />
                <AppText variant="caption" style={styles.flex}>Editing your message</AppText>
                <Pressable onPress={() => { setEditing(null); setDraft(""); }} hitSlop={8} accessibilityRole="button"><AppText variant="caption" tone="accent">Cancel</AppText></Pressable>
              </View>
            ) : null}
            <View style={styles.composerRow}>
              <TextInput
                ref={input}
                value={draft}
                onChangeText={setDraft}
                placeholder="Write a message…"
                placeholderTextColor={colors.inkMuted}
                multiline
                maxLength={MESSAGE_MAX}
                style={styles.input}
                accessibilityLabel="Message"
              />
              <Pressable
                onPress={() => void send()}
                disabled={!draft.trim() || sending}
                accessibilityRole="button"
                accessibilityLabel={editing ? "Save edit" : "Send message"}
                style={({ pressed }) => [styles.send, (!draft.trim() || sending) && styles.sendOff, pressed && styles.pressed]}
              >
                <Ionicons name={editing ? "checkmark" : "send"} size={20} color={colors.white} />
              </Pressable>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  pad: { paddingHorizontal: spacing.lg, gap: spacing.md },
  center: { textAlign: "center" },
  intro: { alignItems: "center", gap: 4, paddingVertical: spacing.xl },
  day: { alignSelf: "center", marginVertical: spacing.sm, color: colors.inkMuted },
  bubble: { maxWidth: "82%", borderRadius: radius.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: 2 },
  own: { alignSelf: "flex-end", backgroundColor: colors.royalSteel, borderBottomRightRadius: 6 },
  other: { alignSelf: "flex-start", backgroundColor: colors.white, borderWidth: 1, borderColor: colors.hairline, borderBottomLeftRadius: 6 },
  deleted: { backgroundColor: colors.mist, borderWidth: 0 },
  italic: { fontStyle: "italic" },
  time: { alignSelf: "flex-end", fontSize: 11 },
  seen: { alignSelf: "flex-end", marginTop: 2 },
  blocked: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.hairline },
  composer: { backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.hairline, paddingHorizontal: spacing.md, paddingTop: spacing.sm, gap: spacing.xs },
  editing: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  composerRow: { flexDirection: "row", alignItems: "flex-end", gap: spacing.sm },
  input: { flex: 1, minHeight: 44, maxHeight: 140, borderRadius: 22, backgroundColor: colors.cloud, paddingHorizontal: spacing.md, paddingTop: 11, paddingBottom: 11, fontSize: 15, color: colors.ink },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.royalSteel, alignItems: "center", justifyContent: "center" },
  sendOff: { opacity: 0.45 },
  pressed: { opacity: 0.8 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
