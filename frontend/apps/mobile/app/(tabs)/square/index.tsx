import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavScroll } from "../../../src/features/navigation/nav-layout";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useFocusEffect, useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import * as LocalAuthentication from "expo-local-authentication";
import { colors, radius, spacing } from "../../../src/theme";
import { AppText } from "../../../src/components/ui/text";
import { Fab } from "../../../src/components/ui/fab";
import { PageHeader } from "../../../src/components/ui/page-header";
import { IconButton } from "../../../src/components/ui/icon-button";
import { SearchBar } from "../../../src/components/ui/search-bar";
import { Chip } from "../../../src/components/ui/chip";
import { Button } from "../../../src/components/ui/button";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { useTabContentPadding } from "../../../src/components/ui/tab-bar";
import { SubTabSwipe, SwipeChipRow } from "../../../src/components/ui/sub-tab-swipe";
import { confirmDialog, showDialog, showToast } from "../../../src/components/ui/dialog";
import { RowBoundary } from "../../../src/components/ui/row-boundary";
import { useAuthGate } from "../../../src/lib/auth-intent";
import { useAuth } from "../../../src/stores/auth";
import { useOffline } from "../../../src/hooks/use-offline";
import { haptic } from "../../../src/lib/haptics";
import { errorMessage } from "../../../src/lib/errors";
import { ChatAvatar } from "../../../src/features/chat/components/chat-avatar";
import { InboxItem } from "../../../src/features/chat/components/inbox-item";
import { useInbox } from "../../../src/features/chat/hooks";
import { dropConversation } from "../../../src/features/chat/engine";
import {
  clearChat, deleteChat, discover, join, leave, markRead, markUnread, MUTE_OPTIONS, presenceMany, privacyGet, savedId, setMine, type DiscoverRow, type InboxRow,
} from "../../../src/features/chat/api";
import { readAllDrafts } from "../../../src/features/chat/drafts";
import { clock } from "../../../src/features/chat/format";
import {
  compactCount, filterCounts, INBOX_FILTERS, matchesFilter, PIN_LIMIT, rowMatches, unreadSummary, type InboxFilter,
} from "../../../src/features/chat/inbox-tools";

const TAB_COUNT = 2;

/**
 * The Square: chats (General Group pinned on top, then DMs and groups by
 * latest message) and groups (joined + public groups to discover).
 *
 * Turn 132: filter chips (All, Unread, Mentions, Personal, Groups) with counts,
 * unread totals on the section tabs, a ⋯ menu (mark all read, Saved Messages,
 * starred, QR, privacy, devices), "You:" / type icons / "Draft:" in previews,
 * online dots (privacy-checked on the server), @handle search with the match in
 * bold plus "Search messages for …", "View info" in the long-press menu, a pin
 * limit, unread count on Archived, back-to-top, an offline "chats from" note
 * and compact member counts in Discover.
 */
export default function SquareScreen() {
  const router = useRouter();
  const gate = useAuthGate();
  const bottom = useTabContentPadding();
  // Long lists: the bottom bar hides on scroll down and comes back on scroll up.
  const navScroll = useNavScroll();
  const signedIn = useAuth((s) => Boolean(s.session));
  const [tab, setTab] = useState(0);
  const [showArchived, setShowArchived] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [showTop, setShowTop] = useState(false);
  const listRef = useRef<FlatList<InboxRow>>(null);
  const inbox = useInbox();
  const client = useQueryClient();
  const myId = useAuth((s) => s.session?.user.id ?? null);
  const offline = useOffline();

  // Unsent drafts come back each time the Square is shown (they're saved from inside a chat).
  useFocusEffect(useCallback(() => {
    let live = true;
    void readAllDrafts().then((all) => { if (live) setDrafts(all); }).catch(() => undefined);
    return () => { live = false; };
  }, []));

  // Once per account: members without a findable number (e.g. Google sign-ups,
  // where Google doesn't share it) are invited to add one so friends find them.
  useEffect(() => {
    if (!myId || offline) return;
    let live = true;
    const timer = setTimeout(() => void (async () => {
      const link = await import("../../../src/features/chat/phone-link");
      if (!live || !(await link.shouldPromptForPhone(myId))) return;
      const privacy = await privacyGet().catch(() => null);
      if (!live || !privacy) return;
      await link.markPhonePrompted(myId);
      if (privacy.phone_discoverable) return;
      const pick = await showDialog({
        title: "Let friends find you",
        message: "Add your phone number so people who have it in their contacts can find you in chats. It's never shown to anyone, and you can remove it any time.",
        icon: "call-outline",
        actions: [{ id: "add", label: "Add my number" }, { id: "later", label: "Not now", style: "cancel" }],
      });
      if (pick === "add") router.push("/chat-privacy?phone=1" as Href);
    })().catch(() => undefined), 4_000);
    return () => { live = false; clearTimeout(timer); };
  }, [myId, offline]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const rows = inbox.rows;
  // The chats this folder shows before the filter chip and the search are applied.
  const inFolder = useMemo(() => rows.filter((row) => {
    if (row.locked && !unlocked) return false;
    if (Boolean(row.archived) !== showArchived && row.kind !== "general") return false;
    if (showArchived && row.kind === "general") return false;
    return true;
  }), [rows, showArchived, unlocked]);
  const counts = useMemo(() => filterCounts(inFolder), [inFolder]);
  const visible = useMemo(() => inFolder.filter((row) => matchesFilter(row, filter) && rowMatches(row, search)), [inFolder, filter, search]);
  const archivedRows = rows.filter((r) => r.archived && !r.locked);
  const archivedCount = archivedRows.length;
  const archivedUnread = archivedRows.filter((r) => r.unread > 0).length;
  const lockedCount = rows.filter((r) => r.locked).length;
  const groups = useMemo(() => rows.filter((r) => r.kind === "group" || r.kind === "channel" || r.kind === "general"), [rows]);
  const discoverQuery = useQuery({ queryKey: ["chat", "discover", search], queryFn: () => discover(search), enabled: signedIn && tab === 1, staleTime: 60_000 });
  const summary = useMemo(() => unreadSummary(rows.filter((r) => !r.archived && !r.locked)), [rows]);
  const chatsUnread = rows.filter((r) => r.unread > 0 && !r.archived && !r.locked && !r.muted).length;
  const groupsUnread = groups.filter((r) => r.unread > 0 && !r.archived && !r.locked && !r.muted).length;
  const tabs = useMemo(() => [
    { key: "chats", label: chatsUnread ? `Chats · ${chatsUnread}` : "Chats" },
    { key: "groups", label: groupsUnread ? `Groups · ${groupsUnread}` : "Groups" },
  ], [chatsUnread, groupsUnread]);
  // Online dots: only people you have a private chat with; the server applies their privacy.
  const peerIds = useMemo(() => rows.filter((r) => r.kind === "dm" && r.peer).map((r) => r.peer!.user_id).sort(), [rows]);
  const presence = useQuery({ queryKey: ["chat", "presence", peerIds.join(",")], queryFn: () => presenceMany(peerIds), enabled: signedIn && peerIds.length > 0 && !offline, staleTime: 45_000, refetchInterval: 60_000 });
  const onlineIds = presence.data;

  const open = (row: { id: string }) => router.push(`/chats/${row.id}` as Href);

  const unlockFolder = useCallback(async () => {
    if (unlocked) { setUnlocked(false); return; }
    const has = await LocalAuthentication.hasHardwareAsync().catch(() => false);
    const enrolled = has && (await LocalAuthentication.isEnrolledAsync().catch(() => false));
    if (!enrolled) {
      setUnlocked(true);
      return;
    }
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: "Show locked chats", cancelLabel: "Cancel" });
    if (result.success) { haptic.success(); setUnlocked(true); }
  }, [unlocked]);

  const rowMenu = async (row: InboxRow) => {
    haptic.tap();
    const muted = Boolean(row.muted);
    const actions = [
      { id: "pin", label: row.pinned_at ? "Unpin" : "Pin to top" },
      { id: "mute", label: muted ? "Unmute" : "Mute notifications" },
      ...(row.unread ? [{ id: "read", label: "Mark as read" }] : row.kind !== "saved" && row.last ? [{ id: "unread", label: "Mark as unread" }] : []),
      ...(row.kind !== "general" ? [{ id: "archive", label: row.archived ? "Unarchive" : "Archive" }] : []),
      ...(row.kind !== "general" && row.kind !== "saved" ? [{ id: "lock", label: row.locked ? "Remove from locked chats" : "Move to locked chats" }] : []),
      { id: "info", label: row.kind === "dm" ? "View contact" : "View info" },
      ...(row.last ? [{ id: "clear", label: "Clear chat", style: "destructive" as const }] : []),
      ...(row.kind === "dm" || row.kind === "saved" ? [{ id: "delete", label: "Delete chat", style: "destructive" as const }] : []),
      ...(row.kind === "group" || row.kind === "channel" ? [{ id: "leave", label: "Leave", style: "destructive" as const }] : []),
      { id: "cancel", label: "Cancel", style: "cancel" as const },
    ];
    const choice = await showDialog({ title: row.title, actions });
    try {
      if (choice === "info") { router.push(`/chat-info/${row.id}` as Href); return; }
      if (choice === "pin" && !row.pinned_at && rows.filter((r) => r.pinned_at).length >= PIN_LIMIT) {
        showDialog({ title: `You can pin up to ${PIN_LIMIT} chats`, message: "Unpin another chat first, then pin this one.", icon: "pin-outline" });
        return;
      }
      if (choice === "pin") await setMine(row.id, { pinned: !row.pinned_at });
      if (choice === "read") await markRead(row.id);
      if (choice === "unread") await markUnread(row.id);
      if (choice === "clear") {
        if (!(await confirmDialog({ title: `Clear ${row.title}?`, message: "Every message so far is removed from this chat on all your phones. Others still have theirs.", confirmLabel: "Clear chat", destructive: true }))) return;
        await clearChat(row.id);
        dropConversation(row.id);
        showToast("Chat cleared");
      }
      if (choice === "delete") {
        if (!(await confirmDialog({ title: `Delete ${row.title}?`, message: "Its messages are removed on all your phones and it leaves your chat list. It comes back if a new message arrives.", confirmLabel: "Delete chat", destructive: true }))) return;
        await deleteChat(row.id);
        dropConversation(row.id);
        showToast("Chat deleted");
      }
      if (choice === "archive") await setMine(row.id, { archived: !row.archived });
      if (choice === "lock") await setMine(row.id, { locked: !row.locked });
      if (choice === "mute") {
        if (muted) await setMine(row.id, { muted_until: null });
        else {
          const pick = await showDialog({ title: "Mute for", actions: [...MUTE_OPTIONS.map((o) => ({ id: o.label, label: o.label })), { id: "cancel", label: "Cancel", style: "cancel" }] });
          const option = MUTE_OPTIONS.find((o) => o.label === pick);
          if (!option) return;
          await setMine(row.id, { muted_until: option.ms === null ? "infinity" : new Date(Date.now() + option.ms).toISOString() });
        }
      }
      if (choice === "leave") {
        if (!(await confirmDialog({ title: `Leave ${row.title}?`, message: "You'll stop getting its messages.", confirmLabel: "Leave", destructive: true }))) return;
        await leave(row.id);
        showToast("You left the group");
      }
      if (choice && choice !== "cancel") inbox.refresh();
    } catch (error) {
      showToast(errorMessage(error));
    }
  };

  const markAllRead = async () => {
    const unread = rows.filter((r) => r.unread > 0 && !r.locked);
    if (!unread.length) { showToast("No unread chats", { icon: "checkmark-done-outline" }); return; }
    if (!(await confirmDialog({ title: "Mark all as read?", message: `${unread.length} ${unread.length === 1 ? "chat" : "chats"} will be marked as read.`, confirmLabel: "Mark read" }))) return;
    const results = await Promise.allSettled(unread.map((r) => markRead(r.id)));
    inbox.refresh();
    haptic.success();
    showToast(results.some((r) => r.status === "rejected") ? "Some chats couldn't be updated. Try again." : "All chats marked as read", { icon: "checkmark-done-outline" });
  };

  const openSaved = async () => {
    try {
      const id = rows.find((r) => r.kind === "saved")?.id ?? (await savedId());
      router.push(`/chats/${id}` as Href);
    } catch (error) {
      showToast(errorMessage(error));
    }
  };

  const squareMenu = async () => {
    haptic.tap();
    const choice = await showDialog({
      title: "Square",
      actions: [
        { id: "read", label: "Mark all as read" },
        { id: "group", label: "New group" },
        { id: "saved", label: "Saved Messages" },
        { id: "starred", label: "Starred messages" },
        { id: "qr", label: "My QR code and friends" },
        { id: "privacy", label: "Chat privacy" },
        { id: "devices", label: "Chat devices" },
        { id: "cancel", label: "Cancel", style: "cancel" },
      ],
    });
    if (choice === "read") await markAllRead();
    else if (choice === "group") router.push({ pathname: "/chat-new", params: { mode: "group" } } as unknown as Href);
    else if (choice === "saved") await openSaved();
    else if (choice === "starred") router.push({ pathname: "/chat-search", params: { starred: "1" } } as unknown as Href);
    else if (choice === "qr") router.push("/my-qr" as Href);
    else if (choice === "privacy") router.push("/chat-privacy" as Href);
    else if (choice === "devices") router.push("/chat-devices" as Href);
  };

  const onListScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    navScroll(event);
    const far = event.nativeEvent.contentOffset.y > 900;
    if (far !== showTop) setShowTop(far);
  };

  if (!signedIn) {
    return (
      <View style={styles.screen}>
        <PageHeader title="Square" subtitle="Chats and groups for Epe" />
        <EmptyState icon="chatbubbles-outline" title="Chat with Epe" note="Sign in to join the General Group, message people and start groups. Private chats are end-to-end encrypted." actionLabel="Sign in" onAction={() => gate("/(tabs)/square")} />
      </View>
    );
  }

  const header = (
    <PageHeader
      title="Square"
      subtitle="Chats and groups for Epe"
      right={
        <View style={styles.headActions}>
          <IconButton icon="search-outline" label="Search messages" onPress={() => router.push("/chat-search" as Href)} />
          <IconButton icon="ellipsis-vertical" label="More Square options" onPress={() => void squareMenu()} />
        </View>
      }
    >
      <SearchBar value={query} onChangeText={setQuery} placeholder={tab === 0 ? "Search chats, messages or @names" : "Search groups"} />
      <SwipeChipRow items={tabs} index={tab} onChange={setTab} accessibilityLabel="Square sections" />
    </PageHeader>
  );

  return (
    <View style={styles.screen}>
      <SubTabSwipe section index={tab} count={TAB_COUNT} onChange={setTab} header={header}>
        {tab === 0 ? (
          <FlatList<InboxRow>
            ref={listRef}
            onScroll={onListScroll}
            scrollEventThrottle={64}
            data={visible}
            keyExtractor={(row) => row.id}
            renderItem={({ item }) => (
              <RowBoundary name="chat-row">
                <InboxItem
                  row={item}
                  myId={myId}
                  draft={drafts[item.id]}
                  online={Boolean(item.peer && onlineIds?.has(item.peer.user_id))}
                  highlight={search}
                  onPress={() => open(item)}
                  onLongPress={() => void rowMenu(item)}
                />
              </RowBoundary>
            )}
            ListHeaderComponent={
              <View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters} accessibilityRole="tablist" accessibilityLabel="Show chats">
                  {INBOX_FILTERS.map((f) => (
                    <Chip
                      key={f.key}
                      role="tab"
                      label={f.key === "all" || !counts[f.key] ? f.label : `${f.label} ${badgeCount(counts[f.key])}`}
                      selected={filter === f.key}
                      onPress={() => { haptic.select(); setFilter(f.key); }}
                    />
                  ))}
                </ScrollView>
                {offline && inbox.dataUpdatedAt ? (
                  <View style={styles.note} accessibilityLiveRegion="polite">
                    <Ionicons name="cloud-offline-outline" size={14} color={colors.inkMuted} />
                    <AppText variant="caption">Offline · showing chats from {clock(new Date(inbox.dataUpdatedAt).toISOString())}</AppText>
                  </View>
                ) : summary && !showArchived && filter === "all" && !search ? (
                  <View style={styles.note}>
                    <AppText variant="caption" style={styles.flex} onPress={() => setFilter("unread")} accessibilityRole="button" accessibilityHint="Shows only unread chats">{summary}</AppText>
                    <Pressable onPress={() => void markAllRead()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Mark all chats as read">
                      <AppText variant="caption" tone="accent" style={styles.bold}>Mark all read</AppText>
                    </Pressable>
                  </View>
                ) : null}
                {lockedCount && !showArchived ? (
                  <FolderRow icon={unlocked ? "lock-open-outline" : "lock-closed-outline"} label={unlocked ? "Hide locked chats" : "Locked chats"} count={unlocked ? undefined : lockedCount} onPress={() => void unlockFolder()} />
                ) : null}
                {showArchived ? (
                  <FolderRow icon="arrow-back" label="Back to chats" onPress={() => setShowArchived(false)} />
                ) : archivedCount ? (
                  <FolderRow icon="archive-outline" label="Archived" count={archivedCount} unread={archivedUnread} onPress={() => setShowArchived(true)} />
                ) : null}
              </View>
            }
            ListEmptyComponent={
              inbox.isPending && inbox.fetchStatus === "paused" ? (
                <EmptyState icon="cloud-offline-outline" title="You're offline" note="Your chats will appear when you're back online." />
              ) : inbox.isPending ? (
                <View style={styles.pad}>{[0, 1, 2, 3].map((i) => <SkeletonRow key={i} height={64} />)}</View>
              ) : inbox.isError ? (
                <ErrorState error={inbox.error} onRetry={() => void inbox.refetch()} />
              ) : (
                search ? (
                  <EmptyState icon="search-outline" title={`No chats match “${search}”`} note="Try another name, or search inside your messages below." />
                ) : filter !== "all" ? (
                  <EmptyState
                    icon={filter === "unread" ? "checkmark-done-outline" : filter === "mentions" ? "at-outline" : filter === "personal" ? "person-outline" : "people-outline"}
                    title={filter === "unread" ? "You're all caught up" : filter === "mentions" ? "No new mentions" : filter === "personal" ? "No personal chats here" : "No groups here"}
                    note={filter === "unread" ? "New messages will show here." : "Show all chats to see everything."}
                    actionLabel="Show all chats"
                    onAction={() => setFilter("all")}
                  />
                ) : (
                  <EmptyState icon="chatbubbles-outline" title={showArchived ? "No archived chats" : "No chats yet"} note="Start a chat with someone you know, or create a group." actionLabel="New chat" onAction={() => router.push("/chat-new" as Href)} />
                )
              )
            }
            ListFooterComponent={
              search.length >= 2 ? (
                <Pressable onPress={() => router.push({ pathname: "/chat-search", params: { q: search } } as unknown as Href)} style={({ pressed }) => [styles.folder, pressed && styles.pressed]} accessibilityRole="button">
                  <View style={styles.folderIcon}><Ionicons name="search-outline" size={20} color={colors.royalSteel} /></View>
                  <AppText variant="body" style={styles.flex} numberOfLines={2}>Search messages for “{search}”</AppText>
                  <Ionicons name="chevron-forward" size={18} color={colors.silver} />
                </Pressable>
              ) : undefined
            }
            refreshControl={<RefreshControl refreshing={inbox.isRefetching} onRefresh={() => { haptic.select(); void inbox.refetch(); }} colors={[colors.royalSteel]} tintColor={colors.royalSteel} />}
            contentContainerStyle={{ paddingBottom: bottom + 72 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          />
        ) : (
          <FlatList<DiscoverRow>
            data={(discoverQuery.data ?? []).filter((g) => !g.joined)}
            keyExtractor={(row) => row.id}
            ListHeaderComponent={
              <View>
                <AppText variant="label" style={styles.section}>Your groups</AppText>
                {groups.filter((g) => !search || g.title.toLowerCase().includes(search.toLowerCase())).map((row) => (
                  <InboxItem key={row.id} row={row} onPress={() => open(row)} onLongPress={() => void rowMenu(row)} />
                ))}
                {!groups.length ? <AppText variant="small" tone="muted" style={styles.sectionNote}>Groups you join show here.</AppText> : null}
                <View style={styles.newGroup}>
                  <Button label="New group" icon="people-outline" variant="secondary" onPress={() => router.push({ pathname: "/chat-new", params: { mode: "group" } } as unknown as Href)} />
                </View>
                <AppText variant="label" style={styles.section}>Discover public groups</AppText>
              </View>
            }
            renderItem={({ item }) => (
              <DiscoverItem row={item} onJoined={() => { void client.invalidateQueries({ queryKey: ["chat", "discover"] }); inbox.refresh(); }} onOpen={() => open(item)} />
            )}
            ListEmptyComponent={
              discoverQuery.isPending ? <View style={styles.pad}><SkeletonRow height={64} /></View>
                : discoverQuery.isError ? <ErrorState error={discoverQuery.error} onRetry={() => void discoverQuery.refetch()} />
                : <AppText variant="small" tone="muted" style={styles.sectionNote}>{search ? "No public groups match." : "No public groups to join right now."}</AppText>
            }
            contentContainerStyle={{ paddingBottom: bottom + 72 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          />
        )}
      </SubTabSwipe>
      {tab === 0 && showTop ? (
        <Pressable
          onPress={() => { haptic.select(); listRef.current?.scrollToOffset({ offset: 0, animated: true }); }}
          accessibilityRole="button"
          accessibilityLabel="Back to the top of your chats"
          style={({ pressed }) => [styles.toTop, { bottom: bottom + spacing.md }, pressed && styles.toTopPressed]}
        >
          <Ionicons name="arrow-up" size={16} color={colors.white} />
          <AppText variant="caption" tone="inverse" style={styles.bold}>Top</AppText>
        </Pressable>
      ) : null}
      <Fab
        icon={tab === 0 ? "create-outline" : "people-outline"}
        label={tab === 0 ? "New chat" : "New group"}
        accessibilityLabel={tab === 0 ? "Start a new chat" : "Create a group"}
        onPress={() => router.push((tab === 0 ? "/chat-new" : { pathname: "/chat-new", params: { mode: "group" } }) as unknown as Href)}
        bottom={bottom - spacing.xl + spacing.md}
      />
    </View>
  );
}

const badgeCount = (n: number) => (n > 99 ? "99+" : String(n));

function FolderRow({ icon, label, count, unread = 0, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; count?: number; unread?: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.folder, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${label}${count ? `, ${count}` : ""}${unread ? `, ${unread} unread` : ""}`}>
      <View style={styles.folderIcon}><Ionicons name={icon} size={20} color={colors.royalSteel} /></View>
      <AppText variant="subtitle" style={styles.flex}>{label}</AppText>
      {unread ? (
        <View style={styles.folderUnread}><AppText variant="caption" tone="inverse" style={styles.bold}>{badgeCount(unread)}</AppText></View>
      ) : count ? <AppText variant="caption">{count}</AppText> : null}
    </Pressable>
  );
}

function DiscoverItem({ row, onJoined, onOpen }: { row: DiscoverRow; onJoined: () => void; onOpen: () => void }) {
  const [busy, setBusy] = useState(false);
  const act = async () => {
    setBusy(true);
    try {
      const result = await join(row.id);
      if (result === "joined") { showToast(`You joined ${row.title}`); onJoined(); onOpen(); }
      else if (result === "requested") { showToast("Request sent. An admin will review it."); onJoined(); }
      else showToast(result === "banned" ? "You can't join this group." : result === "member_limit" ? "This group is full." : "This group isn't available.");
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.row}>
      <ChatAvatar kind={row.kind} title={row.title} photoKey={row.photo_key} />
      <View style={styles.flex}>
        <AppText variant="subtitle" numberOfLines={1}>{row.title}</AppText>
        {row.about ? <AppText variant="small" tone="muted" numberOfLines={2}>{row.about}</AppText> : null}
        <AppText variant="caption">{compactCount(row.members)} {row.members === 1 ? "member" : "members"}{row.join_approval ? " · approval needed" : ""}</AppText>
      </View>
      {row.joined ? (
        <Button size="sm" variant="secondary" label="Open" onPress={onOpen} />
      ) : (
        <Button size="sm" variant={row.requested ? "secondary" : "primary"} label={row.requested ? "Requested" : row.join_approval ? "Ask to join" : "Join"} disabled={row.requested || busy} loading={busy} onPress={() => void act()} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  pad: { padding: spacing.lg, gap: spacing.sm },
  pressed: { backgroundColor: colors.mist },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2, minHeight: 68, backgroundColor: colors.cloud },
  folder: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingHorizontal: spacing.lg, minHeight: 52 },
  folderIcon: { width: 48, alignItems: "center" },
  section: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs, color: colors.inkMuted },
  sectionNote: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  newGroup: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, borderRadius: radius.md },
  headActions: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  filters: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xs },
  note: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs, minHeight: 32 },
  folderUnread: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.badgeFill, alignItems: "center", justifyContent: "center" },
  toTop: { position: "absolute", alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing.md, minHeight: 36, borderRadius: 18, backgroundColor: colors.navy, elevation: 3 },
  toTopPressed: { opacity: 0.85 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
