import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavScroll } from "../../../src/features/navigation/nav-layout";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { ScrollView } from "../../../src/components/ui/scroll";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { isOfflineFailure, searchCached } from "../../../src/lib/offline-search";
import { offlineSearch } from "../../../src/features/news/offline";
import { colors, radius, spacing } from "../../../src/theme";
import { AppText } from "../../../src/components/ui/text";
import { Chip } from "../../../src/components/ui/chip";
import { PageHeader } from "../../../src/components/ui/page-header";
import { SearchBar } from "../../../src/components/ui/search-bar";
import { SubTabSwipe, SwipeChipRow } from "../../../src/components/ui/sub-tab-swipe";
import { FilterSheet, type FilterGroup } from "../../../src/components/ui/filter-sheet";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { useTabContentPadding } from "../../../src/components/ui/tab-bar";
import { StoryHero, StoryRow } from "../../../src/components/content/story-cards";
import { NEWS_PAGE_SIZE, NEWS_PERIODS, fetchArticleCategories, fetchBreakingNews, fetchNewsFeed, searchNews } from "../../../src/features/news/queries";
import type { NewsListItem } from "../../../src/features/news/types";
import { clearSearches, loadSearches, saveSearch } from "../../../src/features/library/habits";
import { haptic } from "../../../src/lib/haptics";
import { useDataSaverEnabled } from "../../../src/features/data/saver";

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export default function NewsScreen() {
  const bottomPadding = useTabContentPadding();
  // Long lists: the bottom bar hides on scroll down and comes back on scroll up.
  const navScroll = useNavScroll();
  const [category, setCategory] = useState("");
  const [period, setPeriod] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState("");
  const queryClient = useQueryClient();
  // Debounced and lower-cased: one request after typing stops, and "Epe" / "epe" share a cache entry.
  const search = useDebounced(query.trim().toLowerCase(), 400);
  const searching = search.length >= 2;

  const categories = useQuery({ queryKey: ["news", "categories"], queryFn: fetchArticleCategories, staleTime: 30 * 60 * 1000 });
  const saver = useDataSaverEnabled();
  const breaking = useQuery({ queryKey: ["news", "breaking"], queryFn: () => fetchBreakingNews(), refetchInterval: saver ? false : 15 * 60 * 1000, staleTime: 10 * 60 * 1000 });

  const feed = useInfiniteQuery({
    queryKey: ["news", "feed", category, period, searching ? search : ""],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => (searching
      ? searchNews(search, pageParam, category, period).catch(async (error: unknown) => {
          // Offline: search the stories already on this phone — the saved feeds
          // first (they survive a restart), then anything still in memory.
          if (pageParam === 0 && isOfflineFailure(error)) {
            const saved = await offlineSearch(search);
            const memory = searchCached<NewsListItem>(queryClient, ["news", "home", "article"], search, ["title", "excerpt", "summary", "category", "category_name"], (v) => typeof v.title === "string" && typeof v.slug === "string");
            const seen = new Set(saved.map((item) => item.slug));
            return [...saved, ...memory.filter((item) => !seen.has(item.slug))];
          }
          throw error;
        })
      : fetchNewsFeed(pageParam, category, period)),
    staleTime: 5 * 60 * 1000,
    getNextPageParam: (last, pages) => (last.length < NEWS_PAGE_SIZE ? undefined : pages.length * NEWS_PAGE_SIZE),
  });

  // Recent searches (kept on this phone): remembered once a search finds stories.
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  useEffect(() => {
    void loadSearches().then(setRecentSearches);
  }, []);
  const found = searching && (feed.data?.pages[0]?.length ?? 0) > 0;
  useEffect(() => {
    if (found) void saveSearch(search).then(setRecentSearches);
  }, [found, search]);

  const items = useMemo(() => {
    const seen = new Set<string>();
    return (feed.data?.pages.flat() ?? []).filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
  }, [feed.data]);

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    haptic.select();
    setRefreshing(true);
    try {
      await Promise.all([feed.refetch(), breaking.refetch()]);
    } finally {
      setRefreshing(false);
    }
  }, [feed, breaking]);

  const breakingStory = !searching && !category && !period ? breaking.data?.[0] : undefined;
  const filterGroups: FilterGroup[] = [
    { key: "category", label: "Section", options: [{ value: "", label: "All sections" }, ...(categories.data ?? []).map((item) => ({ value: item.slug, label: item.label }))] },
    { key: "period", label: "When", options: NEWS_PERIODS.map((item) => ({ value: item.value, label: item.label })) },
  ];
  // Sub-tabs: "All" plus every section; swipe left/right moves between them, and past
  // the ends to the neighbouring main section (Home / Square).
  const sectionTabs = useMemo(() => [{ key: "", label: "All" }, ...(categories.data ?? []).map((item) => ({ key: item.slug, label: item.label }))], [categories.data]);
  const sectionIndex = Math.max(0, sectionTabs.findIndex((tab) => tab.key === category));
  const selectSection = (next: number) => setCategory(sectionTabs[next]?.key ?? "");
  const lead = !searching && items.length > 0 ? items[0] : undefined;
  const rest = lead ? items.slice(1) : items;

  const header = (
    <View style={styles.listHeader}>
      {breakingStory ? (
        <View style={styles.breaking} accessibilityRole="alert">
          <View style={styles.livePill}>
            <View style={styles.liveDot} />
            <AppText variant="label" tone="inverse">
              Breaking
            </AppText>
          </View>
          <AppText variant="small" tone="inverse" numberOfLines={2} style={styles.flex}>
            {breakingStory.title}
          </AppText>
        </View>
      ) : null}
      {lead ? <StoryHero story={lead} height={320} /> : null}
      {searching && items.length > 0 ? (
        <AppText variant="small" tone="muted">
          Results for “{search}”
        </AppText>
      ) : null}
    </View>
  );

  const renderEmpty = () => {
    if (feed.isPending) {
      return (
        <View>
          <SkeletonRow height={260} />
          <SkeletonRow />
          <SkeletonRow />
        </View>
      );
    }
    if (feed.isError) return <ErrorState error={feed.error} onRetry={() => void feed.refetch()} />;
    return searching ? (
      <EmptyState icon="search-outline" title="No matching stories" note="Try a different word, or clear the search to see the latest news." actionLabel="Clear search" onAction={() => setQuery("")} />
    ) : (
      <EmptyState icon="newspaper-outline" title="No stories yet" note={period ? "Nothing was published in this period. Try a wider date in the filters." : category ? "Nothing has been published in this section yet." : "The newsroom hasn’t published any stories yet. Pull down to check again."} />
    );
  };

  return (
    <View style={styles.screen}>
      <SubTabSwipe section index={sectionIndex} count={sectionTabs.length} onChange={selectSection} header={
      <PageHeader title="News" subtitle="Verified reporting from across Epe Division">
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search..." onFilterPress={() => setFiltersOpen(true)} filterActive={Boolean(category || period)} />
        <SwipeChipRow items={sectionTabs} index={sectionIndex} onChange={selectSection} accessibilityLabel="News sections" />
        {!query && recentSearches.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityLabel="Recent searches">
            {recentSearches.map((term) => (
              <Chip key={term} label={term} icon="time-outline" onPress={() => { haptic.select(); setQuery(term); }} />
            ))}
            <Chip label="Clear" icon="close" onPress={() => { haptic.select(); setRecentSearches([]); void clearSearches(); }} />
          </ScrollView>
        ) : null}
      </PageHeader>
      }>
      <FlatList<NewsListItem>
        onScroll={navScroll}
        scrollEventThrottle={64}
        data={rest}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <StoryRow story={item} highlight={searching ? search : undefined} />}
        ListHeaderComponent={header}
        ListEmptyComponent={lead ? undefined : renderEmpty()}
        ListFooterComponent={
          feed.isFetchingNextPage ? (
            <SkeletonRow />
          ) : feed.isError && items.length > 0 ? (
            <ErrorState error={feed.error} onRetry={() => void feed.fetchNextPage()} />
          ) : !feed.hasNextPage && items.length > NEWS_PAGE_SIZE ? (
            <AppText variant="caption" style={styles.end}>
              You’re all caught up.
            </AppText>
          ) : undefined
        }
        onEndReached={() => {
          if (feed.hasNextPage && !feed.isFetchingNextPage && !feed.isError) void feed.fetchNextPage();
        }}
        onEndReachedThreshold={0.4}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.royalSteel]} tintColor={colors.royalSteel} />}
        contentContainerStyle={[styles.content, { paddingBottom: bottomPadding }]}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      />
      </SubTabSwipe>
      <FilterSheet
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        groups={filterGroups}
        values={{ category, period }}
        defaults={{ category: "", period: "" }}
        onApply={(values) => {
          setCategory(values.category ?? "");
          setPeriod(values.period ?? "");
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  chips: { gap: spacing.sm, paddingRight: spacing.lg },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  listHeader: { gap: spacing.md, marginBottom: spacing.sm },
  breaking: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.midnight, borderRadius: radius.lg, padding: spacing.md },
  livePill: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.live, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 4 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.surface },
  end: { textAlign: "center", paddingVertical: spacing.xl },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
