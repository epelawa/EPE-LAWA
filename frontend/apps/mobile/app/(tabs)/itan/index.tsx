/**
 * Itan Ilu Mi tab — the story of our towns. Stories are published only by the
 * EPE LAWA team; everyone can read, listen, bookmark (on this phone) and share.
 * Town and category filters, pinned and featured first, a saved-only view.
 * Two columns on tablets and in landscape.
 */
import { useNavScroll } from "../../../src/features/navigation/nav-layout";
import { useEffect, useMemo, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { useContentWidth } from "../../../src/lib/content-frame";
import { useQuery } from "@tanstack/react-query";
import { ScrollView } from "../../../src/components/ui/scroll";
import { SubTabSwipe, SwipeChipRow } from "../../../src/components/ui/sub-tab-swipe";
import { colors, spacing } from "../../../src/theme";
import { AppText } from "../../../src/components/ui/text";
import { Chip } from "../../../src/components/ui/chip";
import { PageHeader } from "../../../src/components/ui/page-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { useTabContentPadding } from "../../../src/components/ui/tab-bar";
import { fetchItanFeed, fetchItanPlaces, fetchItanStoriesByIds, useItanBookmarks, type ItanStory } from "../../../src/features/itan/api";
import { ItanCard, ItanRow, useRailCardWidth } from "../../../src/features/itan/cards";

export default function ItanScreen() {
  const bottom = useTabContentPadding();
  // Long lists: the bottom bar hides on scroll down and comes back on scroll up.
  const navScroll = useNavScroll();
  const width = useContentWidth();
  const columns = width >= 700 ? 2 : 1;
  const [townId, setTownId] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [savedOnly, setSavedOnly] = useState(false);
  const bookmarks = useItanBookmarks((s) => s.ids);
  const loadBookmarks = useItanBookmarks((s) => s.load);
  useEffect(() => { void loadBookmarks(); }, [loadBookmarks]);
  const places = useQuery({ queryKey: ["itan", "places"], queryFn: fetchItanPlaces, staleTime: 30 * 60_000 });
  const feed = useQuery({ queryKey: ["itan", "feed", townId, categoryId], queryFn: () => fetchItanFeed({ townId, categoryId }), enabled: !savedOnly, staleTime: 5 * 60_000 });
  const saved = useQuery({ queryKey: ["itan", "saved", bookmarks.join(",")], queryFn: () => fetchItanStoriesByIds(bookmarks), enabled: savedOnly });
  const source = savedOnly ? saved : feed;
  const list = useMemo(() => source.data ?? [], [source.data]);
  const lead = !savedOnly && !townId && !categoryId ? list.filter((s) => s.is_pinned || s.is_featured).slice(0, 5) : [];
  const rest = list.filter((s) => !lead.includes(s));
  const railWidth = useRailCardWidth();
  // Sub-tabs: All, Saved, then each town. Swipe between them; past the ends, on to Square / Discover.
  const tabs = useMemo(() => [
    { key: "all", label: "All" },
    { key: "saved", label: `Saved${bookmarks.length ? ` (${bookmarks.length})` : ""}`, icon: "bookmark-outline" as const },
    ...(places.data?.towns ?? []).map((town) => ({ key: town.id, label: town.name })),
  ], [bookmarks.length, places.data?.towns]);
  const tabIndex = savedOnly ? 1 : townId ? Math.max(0, tabs.findIndex((tab) => tab.key === townId)) : 0;
  const selectTab = (next: number) => {
    const key = tabs[next]?.key ?? "all";
    setSavedOnly(key === "saved");
    setTownId(key === "all" || key === "saved" ? null : key);
  };

  const header = (
    <View style={styles.headerStack}>
      {lead.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail} style={styles.bleed}>
          {lead.map((story) => <ItanCard key={story.id} story={story} width={railWidth} />)}
        </ScrollView>
      ) : null}
      {rest.length ? <AppText variant="label" tone="accent">{savedOnly ? "Saved on this phone" : townId || categoryId ? "Stories" : "All stories"}</AppText> : null}
    </View>
  );

  return (
    <SubTabSwipe section index={tabIndex} count={tabs.length} onChange={selectTab} style={styles.screen} header={
      <PageHeader title="Itan Ilu Mi" subtitle="The stories of our towns, told by EPE LAWA">
        <SwipeChipRow items={tabs} index={tabIndex} onChange={selectTab} accessibilityLabel="Itan Ilu Mi towns" />
        {!savedOnly && (places.data?.categories ?? []).length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {(places.data?.categories ?? []).map((cat) => <Chip key={cat.id} label={cat.name} selected={categoryId === cat.id} onPress={() => setCategoryId(categoryId === cat.id ? null : cat.id)} />)}
          </ScrollView>
        ) : null}
      </PageHeader>
      }>
      {source.isPending && !(savedOnly && !bookmarks.length) ? (
        <View style={styles.pad}>{[0, 1, 2].map((i) => <SkeletonRow key={i} />)}</View>
      ) : source.isError ? (
        <ErrorState error={source.error} onRetry={() => void source.refetch()} />
      ) : (
        <FlatList<ItanStory>
          onScroll={navScroll}
          scrollEventThrottle={64}
          key={`cols-${columns}`}
          data={rest}
          numColumns={columns}
          keyExtractor={(story) => story.id}
          columnWrapperStyle={columns > 1 ? styles.columns : undefined}
          contentContainerStyle={[styles.list, { paddingBottom: bottom }]}
          refreshControl={<RefreshControl refreshing={source.isRefetching} onRefresh={() => void source.refetch()} tintColor={colors.royalSteel} />}
          ListHeaderComponent={header}
          ListEmptyComponent={lead.length ? <View /> : savedOnly ? (
            <EmptyState icon="bookmark-outline" title="No saved stories yet" note="Tap the bookmark on any story to keep it here — saved on this phone only." />
          ) : (
            <EmptyState icon="book-outline" title="No stories here yet" note="The EPE LAWA team is gathering the histories of our towns. New stories appear here as soon as they are published." />
          )}
          renderItem={({ item }) => <View style={columns > 1 ? styles.flex : undefined}><ItanRow story={item} /></View>}
        />
      )}
    </SubTabSwipe>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  pad: { paddingHorizontal: spacing.lg, gap: spacing.md },
  chips: { gap: spacing.sm, paddingRight: spacing.lg },
  list: { paddingHorizontal: spacing.lg, gap: spacing.md },
  columns: { gap: spacing.md },
  headerStack: { gap: spacing.md, marginBottom: spacing.xs },
  rail: { gap: spacing.md, paddingHorizontal: spacing.lg },
  bleed: { marginHorizontal: -spacing.lg },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
