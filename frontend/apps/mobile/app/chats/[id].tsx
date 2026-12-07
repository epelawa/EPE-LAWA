import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { AppError, errorMessage, toAppError } from "../../src/lib/errors";
import {
  chatErrorText, deleteMessage, fetchInbox, fetchInfo, fetchMessage, fetchPage, INBOX_KEY, markRead, pin, previewOf, privacyGet, react, report,
  REPORT_REASONS, star, UNREAD_KEY, vote, type ChatContent, type ChatInfo, type InboxRow,
} from "../../src/features/chat/api";
import { editContent, forget, remember, resolveMessages, sendContent, type UiMessage } from "../../src/features/chat/engine";
import { ensureDevice, identityChangedAt } from "../../src/features/chat/crypto/e2ee";
import { uploadChatFile } from "../../src/features/chat/media";
import { useChatTopic } from "../../src/features/chat/live";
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

export default function ChatScreen() {
  const { id: raw } = useLocalSearchParams<{ id: string }>();
  const id = typeof raw === "string" && UUID.test(raw) ? raw.toLowerCase() : "";
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const gate = useAuthGate();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const now = useNow();
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [pending, setPending] = useState<UiMessage[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [hasOlder, setHasOlder] = useState(true);
  const [device, setDevice] = useState<{ id: number | null; approved: boolean }>({ id: null, approved: true });
  const [replyTo, setReplyTo] = useState<UiMessage | null>(null);
  const [editing, setEditing] = useState<UiMessage | null>(null);
  const [viewer, setViewer] = useState<{ uri: string; video: boolean } | null>(null);
  const [typing, setTyping] = useState<Record<string, { name: string; at: number }>>({});
  const [forwarding, setForwarding] = useState<UiMessage | null>(null);
  const [searching, setSearching] = useState(false);
  const [needle, setNeedle] = useState("");
  const [pinIndex, setPinIndex] = useState(0);
  const list = useRef<FlatList<Row>>(null);
  const loadingOlder = useRef(false);

  useEffect(() => { if (!userId) gate(`/chats/${id}`); }, [gate, id, userId]);
  usePresence(Boolean(userId && id));

  const info = useQuery({ queryKey: ["chat", "info", id], queryFn: () => fetchInfo(id), enabled: Boolean(id && userId), staleTime: 20_000 });
  const privacy = useQuery({ queryKey: ["chat", "privacy"], queryFn: privacyGet, enabled: Boolean(userId), staleTime: 300_000 });
  const chat = info.data ?? null;

  // E2EE: this phone needs approved keys before it can read or send.
  useEffect(() => {
    if (!userId || !chat?.e2ee) return;
    let live = true;
    ensureDevice(userId).then(
      ({ store, approved }) => { if (live) setDevice({ id: store.deviceId, approved }); },
      () => { if (live) setDevice({ id: null, approved: false }); },
    );
    return () => { live = false; };
  }, [userId, chat?.e2ee]);

  const readable = useCallback(async (rows: Awaited<ReturnType<typeof fetchPage>>) => {
    if (!chat || !userId) return [];
    return resolveMessages(userId, chat, rows);
  }, [chat, userId]);

  const loadLatest = useCallback(async () => {
    if (!chat || !userId || !chat.member) return;
    if (chat.e2ee && device.id === null) return;
    try {
      const rows = await fetchPage(id, chat.e2ee ? device.id : null);
      const next = await readable(rows);
      setMessages((current) => merge(current.filter((m) => !rows.length || m.created_at < rows[rows.length - 1]!.created_at || next.some((n) => n.id === m.id)), next));
      if (!loaded) setHasOlder(rows.length >= 50);
      setLoaded(true);
      setLoadError(null);
    } catch (error) {
      if (!loaded) setLoadError(error);
    }
  }, [chat, device.id, id, loaded, readable, userId]);

  useEffect(() => { void loadLatest(); }, [chat?.id, chat?.member, device.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadOlder = async () => {
    if (!hasOlder || loadingOlder.current || !messages.length || !chat) return;
    loadingOlder.current = true;
    try {
      const rows = await fetchPage(id, chat.e2ee ? device.id : null, messages[messages.length - 1]!.created_at);
      const next = await readable(rows);
      setMessages((current) => merge(current, next));
      setHasOlder(rows.length >= 50);
    } catch {
      // Scrolling up again retries.
    } finally {
      loadingOlder.current = false;
    }
  };

  const refreshOne = useCallback(async (messageId: string) => {
    if (!chat) return;
    const row = await fetchMessage(messageId, chat.e2ee ? device.id : null).catch(() => null);
    if (!row) { setMessages((current) => current.filter((m) => m.id !== messageId)); return; }
    const [next] = await readable([row]);
    if (next) setMessages((current) => merge(current, [next]));
  }, [chat, device.id, readable]);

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
    if (event === "message" || event === "resync") void loadLatest();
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

  const send = async (outgoing: Outgoing) => {
    if (!chat || !userId) return;
    haptic.tap();
    if (editing) {
      const target = editing;
      setEditing(null);
      try {
        await editContent(userId, chat, target.id, { ...(target.content ?? { t: "text" }), body: outgoing.content.body });
        void refreshOne(target.id);
      } catch (error) {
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
      id: localId, localId, conversation_id: id, sender_id: userId, sender_device: device.id, sender: null, as_org: false, kind: content.t, body: null, media: null, payload: null,
      reply_to: reply?.id ?? null, forwarded: false, mentions: outgoing.mentions, edited_at: null, deleted: false, created_at: new Date().toISOString(), expires_at: null,
      envelope: null, reactions: [], starred: false, poll: null, content, state: "pending",
    };
    setPending((p) => [placeholder, ...p]);
    try {
      if (outgoing.upload) content.media = await uploadChatFile(id, outgoing.upload, chat.e2ee);
      const result = await sendContent(userId, chat, content, { replyTo: reply?.id ?? null, mentions: outgoing.mentions });
      setPending((p) => p.filter((m) => m.localId !== localId));
      await refreshOne(result.id);
      void client.invalidateQueries({ queryKey: INBOX_KEY });
    } catch (error) {
      const app = toAppError(error);
      setPending((p) => p.map((m) => (m.localId === localId ? { ...m, state: "failed", body: app.code ? chatErrorText(app.code) : errorMessage(error) } : m)));
      if (app.code === "device_pending") setDevice((d) => ({ ...d, approved: false }));
    }
  };

  const retry = (message: UiMessage) => {
    setPending((p) => p.filter((m) => m.localId !== message.localId));
    if (message.content) void send({ content: message.content, mentions: message.mentions });
  };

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
  const pins = chat?.pins ?? [];
  const pinShown = pins.length ? pins[pinIndex % pins.length] : null;
  const pinText = pinShown ? (pinShown.body ?? previewOf(messages.find((m) => m.id === pinShown.message_id)?.content ?? null, chat?.e2ee ? "e2ee" : undefined)) : "";

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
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
            const index = rows.findIndex((r) => r.kind === "msg" && r.message.id === pinShown.message_id);
            if (index >= 0) list.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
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
        {!loaded && !loadError ? (
          <View style={styles.pad}>{[0, 1, 2].map((i) => <SkeletonRow key={i} height={56} />)}</View>
        ) : loadError || info.isError ? (
          <ErrorState error={loadError ?? info.error} onRetry={() => { setLoadError(null); void info.refetch(); void loadLatest(); }} />
        ) : (
          <FlatList
            ref={list}
            inverted
            data={rows}
            keyExtractor={(row) => row.key}
            onEndReached={() => void loadOlder()}
            onEndReachedThreshold={0.3}
            onScrollToIndexFailed={() => showToast("Scroll up to load that message.")}
            contentContainerStyle={styles.listContent}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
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
                  onReplyPress={(replyId) => {
                    const target = rows.findIndex((r) => r.kind === "msg" && r.message.id === replyId);
                    if (target >= 0) list.current?.scrollToIndex({ index: target, animated: true, viewPosition: 0.5 });
                  }}
                  onReact={(emoji) => void react(m.id, m.reactions.find((r) => r.mine)?.emoji === emoji ? null : emoji).then(() => refreshOne(m.id)).catch(() => undefined)}
                />
              );
            }}
          />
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
  forwardRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 52 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
