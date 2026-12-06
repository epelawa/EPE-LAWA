import { useCallback, useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, TextInput, View } from "react-native";
import { ScrollView } from "../../../src/components/ui/scroll";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { IconButton } from "../../../src/components/ui/icon-button";
import { fetchUnreadTotal, UNREAD_KEY } from "../../../src/features/community/social";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow, spacing } from "../../../src/theme";
import { AppText } from "../../../src/components/ui/text";
import { Chip } from "../../../src/components/ui/chip";
import { Fab } from "../../../src/components/ui/fab";
import { PageHeader } from "../../../src/components/ui/page-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { useTabContentPadding } from "../../../src/components/ui/tab-bar";
import { ThreadRow } from "../../../src/components/content/directory-cards";
import { SQUARE_PAGE_SIZE, fetchSquareCategories, fetchSquareFeed, fetchUnreadThreadIds } from "../../../src/features/community/queries";
import { SQUARE_SORTS, cleanSearch, feedThreads, unreadSet, type SquareSort } from "../../../src/features/community/chat";
import { useSquareActivity } from "../../../src/features/community/live";
import { useSquareStore } from "../../../src/features/community/store";
import type { SquareThread } from "../../../src/features/community/types";
import { useAuthGate } from "../../../src/lib/auth-intent";
import { useAuth } from "../../../src/stores/auth";
import { haptic } from "../../../src/lib/haptics";
import { RowBoundary } from "../../../src/components/ui/row-boundary";
import { useBlockList, withoutBlocked } from "../../../src/features/community/blocks";

export default function SquareScreen() {
  const router = useRouter();
  const gate = useAuthGate();
  const bottomPadding = useTabContentPadding();
  const session = useAuth((s) => s.session);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [sort, setSort] = useState<SquareSort>("active");
  const [savedOnly, setSavedOnly] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const saved = useSquareStore((s) => s.saved);
  const hydrate = useSquareStore((s) => s.hydrate);
  const activity = useSquareActivity();
  // Unread private messages: a dot on the Messages button (refreshed on focus and every 2 minutes).
  const unreadMessages = useQuery({ queryKey: [...UNREAD_KEY, session?.user.id ?? null], queryFn: fetchUnreadTotal, enabled: Boolean(session), staleTime: 60_000, refetchInterval: 120_000 });

  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  // Debounce typing so the database sees one query per pause, not per key.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(cleanSearch(typed)), 350);
    return () => clearTimeout(timer);
  }, [typed]);

  const categories = useQuery({ queryKey: ["square", "categories"], queryFn: fetchSquareCategories, staleTime: 30 * 60 * 1000 });
  const savedKey = savedOnly ? saved.join(",") : "";
  const feed = useInfiniteQuery({
    queryKey: ["square", "feed", categoryId, sort, search, savedKey],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchSquareFeed(pageParam, categoryId, { sort, search, ids: savedOnly ? saved : undefined }),
    getNextPageParam: (last, pages) => (last.length < SQUARE_PAGE_SIZE ? undefined : pages.length),
  });
  const unread = useQuery({
    queryKey: ["square", "unread", session?.user.id ?? "guest"],
    queryFn: () => fetchUnreadThreadIds(60),
    enabled: Boolean(session),
    staleTime: 2 * 60 * 1000,
  });
  // Everything read from the cache is shape-checked: a bad row is skipped, never a crash.
  const blockList = useBlockList();
  const blocked = blockList.ids;
  // Discussions started by members you blocked are hidden for you only, and nothing
  // shows until your block list is known.
  const threads = useMemo(() => (blockList.ready ? withoutBlocked(feedThreads(feed.data?.pages), blocked) : []), [feed.data, blocked, blockList.ready]);
  const categoryList = useMemo(() => (Array.isArray(categories.data) ? categories.data.filter((c) => c && typeof c.id === "string" && typeof c.name === "string") : []), [categories.data]);
  const activeCategory = categoryList.find((c) => c.id === categoryId) ?? null;
  const savedSet = useMemo(() => new Set(saved), [saved]);
  const unreadIds = useMemo(() => unreadSet(unread.data), [unread.data]);

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    activity.reset();
    try {
      await Promise.all([feed.refetch(), session ? unread.refetch() : Promise.resolve()]);
    } finally {
      setRefreshing(false);
    }
  }, [activity, feed, session, unread]);

  const startThread = () => {
    if (gate("/new-thread")) router.push("/new-thread");
  };

  const empty = search
    ? { icon: "search-outline" as const, title: `No discussions match “${search}”`, note: "Try fewer or different words, or start the conversation yourself.", action: "Start a discussion" }
    : savedOnly
      ? { icon: "bookmark-outline" as const, title: "No saved discussions yet", note: "Tap the bookmark on any discussion to keep it here — saved on this phone only.", action: "Browse all topics" }
      : activeCategory
        ? { icon: "chatbubbles-outline" as const, title: `No discussions in ${activeCategory.name} yet`, note: "Be the first — ask a question, share news from your area or rally neighbours.", action: "Start a discussion" }
        : { icon: "chatbubbles-outline" as const, title: "The Square is quiet", note: "Start the first conversation — ask a question, share news from your area or rally neighbours.", action: "Start a discussion" };

  return (
    <View style={styles.screen}>
      <PageHeader
        title="Village Square"
        subtitle="Where Epe talks — ask, share and organise"
        right={<IconButton icon="chatbubbles-outline" label={unreadMessages.data ? `Messages, ${unreadMessages.data} unread` : "Messages"} dot={Boolean(unreadMessages.data)} onPress={() => { if (gate("/messages")) router.push("/messages" as Href); }} />}
      >
        <View style={styles.searchRow}>
          {searchOpen ? (
            <View style={styles.searchBox}>
              <Ionicons name="search" size={16} color={colors.inkMuted} />
              <TextInput
                value={typed}
                onChangeText={setTyped}
                placeholder="Search discussions"
                placeholderTextColor={colors.silver}
                autoFocus
                returnKeyType="search"
                style={styles.searchInput}
                accessibilityLabel="Search discussions"
                maxLength={80}
              />
              <Pressable
                onPress={() => {
                  setTyped("");
                  setSearch("");
                  setSearchOpen(false);
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close search"
              >
                <Ionicons name="close-circle" size={18} color={colors.inkMuted} />
              </Pressable>
            </View>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {SQUARE_SORTS.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  icon={option.value === "active" ? "pulse-outline" : option.value === "newest" ? "sparkles-outline" : "chatbubbles-outline"}
                  selected={sort === option.value && !savedOnly}
                  onPress={() => {
                    haptic.select();
                    setSavedOnly(false);
                    setSort(option.value);
                  }}
                  role="tab"
                />
              ))}
              <Chip
                label={saved.length ? `Saved · ${saved.length}` : "Saved"}
                icon="bookmark-outline"
                selected={savedOnly}
                onPress={() => {
                  haptic.select();
                  setSavedOnly((v) => !v);
                }}
                role="tab"
              />
            </ScrollView>
          )}
          {!searchOpen ? (
            <Pressable onPress={() => setSearchOpen(true)} style={({ pressed }) => [styles.searchButton, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel="Search discussions" hitSlop={6}>
              <Ionicons name="search" size={18} color={colors.royalSteel} />
            </Pressable>
          ) : null}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Chip label="All topics" selected={!categoryId} onPress={() => setCategoryId(null)} role="tab" />
          {categoryList.map((category) => (
            <Chip key={category.id} label={category.name} selected={categoryId === category.id} onPress={() => setCategoryId(category.id)} role="tab" />
          ))}
        </ScrollView>
      </PageHeader>

      <FlatList<SquareThread>
        data={threads}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <RowBoundary name="square-thread">
            <ThreadRow thread={item} unread={unreadIds.has(item.id)} saved={savedSet.has(item.id)} />
          </RowBoundary>
        )}
        ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
        ListHeaderComponent={
          activeCategory?.description ? (
            <View style={styles.about}>
              <Ionicons name="information-circle-outline" size={18} color={colors.royalSteel} />
              <AppText variant="small" tone="soft" style={styles.flex}>
                {activeCategory.description}
              </AppText>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          feed.isPending || !blockList.ready ? (
            <View>
              <SkeletonRow />
              <SkeletonRow />
              <SkeletonRow />
            </View>
          ) : feed.isError ? (
            <ErrorState error={feed.error} onRetry={() => void feed.refetch()} />
          ) : (
            <EmptyState
              icon={empty.icon}
              title={empty.title}
              note={empty.note}
              actionLabel={empty.action}
              onAction={savedOnly && !search ? () => setSavedOnly(false) : startThread}
            />
          )
        }
        ListFooterComponent={
          feed.isFetchingNextPage ? <SkeletonRow /> : feed.isError && threads.length > 0 ? <ErrorState error={feed.error} onRetry={() => void feed.fetchNextPage()} /> : undefined
        }
        onEndReached={() => {
          if (feed.hasNextPage && !feed.isFetchingNextPage && !feed.isError) void feed.fetchNextPage();
        }}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.royalSteel]} tintColor={colors.royalSteel} />}
        contentContainerStyle={[styles.content, { paddingBottom: bottomPadding + 64 }]}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      />

      {activity.fresh > 0 ? (
        <Pressable
          onPress={() => {
            haptic.tap();
            void onRefresh();
          }}
          style={styles.livePill}
          accessibilityRole="button"
          accessibilityLabel={`New replies in ${activity.fresh} discussions. Refresh`}
        >
          <View style={styles.liveDot} />
          <AppText variant="small" tone="inverse" style={styles.bold}>
            {activity.fresh === 1 ? "New reply · tap to refresh" : `New replies in ${activity.fresh} discussions`}
          </AppText>
          <Ionicons name="arrow-up" size={14} color={colors.white} />
        </Pressable>
      ) : null}

      <Fab icon="create-outline" label="New post" accessibilityLabel="Start a discussion" onPress={startThread} bottom={bottomPadding - spacing.xl + spacing.md} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  chips: { gap: spacing.sm, paddingRight: spacing.lg },
  searchRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  searchButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.white, alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  searchBox: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.white, borderRadius: radius.pill, paddingHorizontal: spacing.md, height: 40, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  searchInput: { flex: 1, fontSize: 15, color: colors.ink, paddingVertical: 0 },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  about: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.mist, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md },
  livePill: {
    position: "absolute",
    alignSelf: "center",
    top: 200,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.navy,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    ...shadow.raised,
  },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.success },
  pressed: { opacity: 0.6 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
