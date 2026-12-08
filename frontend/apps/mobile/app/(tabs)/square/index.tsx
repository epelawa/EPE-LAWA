import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavScroll } from "../../../src/features/navigation/nav-layout";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import * as LocalAuthentication from "expo-local-authentication";
import { colors, radius, spacing } from "../../../src/theme";
import { AppText } from "../../../src/components/ui/text";
import { Fab } from "../../../src/components/ui/fab";
import { PageHeader } from "../../../src/components/ui/page-header";
import { IconButton } from "../../../src/components/ui/icon-button";
import { SearchBar } from "../../../src/components/ui/search-bar";
import { Button } from "../../../src/components/ui/button";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { useTabContentPadding } from "../../../src/components/ui/tab-bar";
import { SubTabSwipe, SwipeChipRow } from "../../../src/components/ui/sub-tab-swipe";
import { confirmDialog, showDialog, showToast } from "../../../src/components/ui/dialog";
import { RowBoundary } from "../../../src/components/ui/row-boundary";
import { useAuthGate } from "../../../src/lib/auth-intent";
import { useAuth } from "../../../src/stores/auth";
import { haptic } from "../../../src/lib/haptics";
import { errorMessage } from "../../../src/lib/errors";
import { ChatAvatar } from "../../../src/features/chat/components/chat-avatar";
import { InboxItem } from "../../../src/features/chat/components/inbox-item";
import { useInbox } from "../../../src/features/chat/hooks";
import {
  discover, join, leave, markRead, MUTE_OPTIONS, setMine, type DiscoverRow, type InboxRow,
} from "../../../src/features/chat/api";

const TABS = [{ key: "chats", label: "Chats" }, { key: "groups", label: "Groups" }] as const;

/**
 * The Square: chats (General Group pinned on top, then DMs and groups by
 * latest message) and groups (joined + public groups to discover).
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
  const inbox = useInbox();
  const client = useQueryClient();

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const rows = inbox.rows;
  const visible = useMemo(() => {
    const needle = search.toLowerCase();
    return rows.filter((row) => {
      if (row.locked && !unlocked) return false;
      if (Boolean(row.archived) !== showArchived && row.kind !== "general") return false;
      if (showArchived && row.kind === "general") return false;
      if (needle && !row.title.toLowerCase().includes(needle) && !(row.last?.body ?? "").toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [rows, search, showArchived, unlocked]);
  const archivedCount = rows.filter((r) => r.archived && !r.locked).length;
  const lockedCount = rows.filter((r) => r.locked).length;
  const groups = useMemo(() => rows.filter((r) => r.kind === "group" || r.kind === "channel" || r.kind === "general"), [rows]);
  const discoverQuery = useQuery({ queryKey: ["chat", "discover", search], queryFn: () => discover(search), enabled: signedIn && tab === 1, staleTime: 60_000 });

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
      ...(row.unread ? [{ id: "read", label: "Mark as read" }] : []),
      ...(row.kind !== "general" ? [{ id: "archive", label: row.archived ? "Unarchive" : "Archive" }] : []),
      ...(row.kind !== "general" && row.kind !== "saved" ? [{ id: "lock", label: row.locked ? "Remove from locked chats" : "Move to locked chats" }] : []),
      ...(row.kind === "group" || row.kind === "channel" ? [{ id: "leave", label: "Leave", style: "destructive" as const }] : []),
      { id: "cancel", label: "Cancel", style: "cancel" as const },
    ];
    const choice = await showDialog({ title: row.title, actions });
    try {
      if (choice === "pin") await setMine(row.id, { pinned: !row.pinned_at });
      if (choice === "read") await markRead(row.id);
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
      right={<IconButton icon="search-outline" label="Search messages" onPress={() => router.push("/chat-search" as Href)} />}
    >
      <SearchBar value={query} onChangeText={setQuery} placeholder={tab === 0 ? "Search chats" : "Search groups"} />
      <SwipeChipRow items={TABS} index={tab} onChange={setTab} accessibilityLabel="Square sections" />
    </PageHeader>
  );

  return (
    <View style={styles.screen}>
      <SubTabSwipe section index={tab} count={TABS.length} onChange={setTab} header={header}>
        {tab === 0 ? (
          <FlatList<InboxRow>
            onScroll={navScroll}
            scrollEventThrottle={64}
            data={visible}
            keyExtractor={(row) => row.id}
            renderItem={({ item }) => (
              <RowBoundary name="chat-row">
                <InboxItem row={item} onPress={() => open(item)} onLongPress={() => void rowMenu(item)} />
              </RowBoundary>
            )}
            ListHeaderComponent={
              <View>
                {lockedCount && !showArchived ? (
                  <FolderRow icon={unlocked ? "lock-open-outline" : "lock-closed-outline"} label={unlocked ? "Hide locked chats" : "Locked chats"} count={unlocked ? undefined : lockedCount} onPress={() => void unlockFolder()} />
                ) : null}
                {showArchived ? (
                  <FolderRow icon="arrow-back" label="Back to chats" onPress={() => setShowArchived(false)} />
                ) : archivedCount ? (
                  <FolderRow icon="archive-outline" label="Archived" count={archivedCount} onPress={() => setShowArchived(true)} />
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
                <EmptyState icon="chatbubbles-outline" title={search ? `No chats match “${search}”` : showArchived ? "No archived chats" : "No chats yet"} note="Start a chat with someone you know, or create a group." actionLabel="New chat" onAction={() => router.push("/chat-new" as Href)} />
              )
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

function FolderRow({ icon, label, count, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; count?: number; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.folder, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={count ? `${label}, ${count}` : label}>
      <View style={styles.folderIcon}><Ionicons name={icon} size={20} color={colors.royalSteel} /></View>
      <AppText variant="subtitle" style={styles.flex}>{label}</AppText>
      {count ? <AppText variant="caption">{count}</AppText> : null}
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
        <AppText variant="small" tone="muted" numberOfLines={2}>{row.about || `${row.members} members`}</AppText>
        <AppText variant="caption">{row.members} {row.members === 1 ? "member" : "members"}{row.join_approval ? " · approval needed" : ""}</AppText>
      </View>
      <Button size="sm" variant={row.requested ? "secondary" : "primary"} label={row.requested ? "Requested" : row.join_approval ? "Ask to join" : "Join"} disabled={row.requested || busy} loading={busy} onPress={() => void act()} />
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
});

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
