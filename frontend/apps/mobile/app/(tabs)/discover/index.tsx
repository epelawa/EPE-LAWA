import { useCallback, useEffect, useMemo, useState } from "react";
import { haptic } from "../../../src/lib/haptics";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { ScrollView } from "../../../src/components/ui/scroll";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { isOfflineFailure, searchCached } from "../../../src/lib/offline-search";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow, spacing, tileGradients } from "../../../src/theme";
import { AppText } from "../../../src/components/ui/text";
import { Chip } from "../../../src/components/ui/chip";
import { PageHeader } from "../../../src/components/ui/page-header";
import { SubTabSwipe } from "../../../src/components/ui/sub-tab-swipe";
import { SearchBar } from "../../../src/components/ui/search-bar";
import { FilterSheet } from "../../../src/components/ui/filter-sheet";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { useTabContentPadding } from "../../../src/components/ui/tab-bar";
import { BusinessRow, PersonRow } from "../../../src/components/content/directory-cards";
import { Fab } from "../../../src/components/ui/fab";
import { DISCOVER_PAGE_SIZE, fetchBusinessCategories, fetchPeopleDirectory, searchBusinesses, searchPeople } from "../../../src/features/discover/queries";
import { SponsoredCarousel } from "../../../src/components/content/sponsored-carousel";

type Segment = "businesses" | "people";

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

export default function DiscoverScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const bottomPadding = useTabContentPadding();
  const [segment, setSegment] = useState<Segment>(params.tab === "people" ? "people" : "businesses");
  const [query, setQuery] = useState("");
  const queryClient = useQueryClient();
  const [category, setCategory] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  // Debounced and lower-cased so typing sends one request and equal searches share a cache entry.
  const q = useDebounced(query.trim().toLowerCase(), 400);

  useEffect(() => {
    if (params.tab === "people" || params.tab === "businesses") setSegment(params.tab);
  }, [params.tab]);

  const categories = useQuery({ queryKey: ["discover", "categories"], queryFn: fetchBusinessCategories, staleTime: 30 * 60 * 1000 });

  const businesses = useInfiniteQuery({
    queryKey: ["discover", "businesses", q, category],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => searchBusinesses(q, category, pageParam).catch((error: unknown) => {
      // Offline: search the businesses already on this phone instead of failing.
      if (pageParam === 0 && q.length >= 2 && isOfflineFailure(error)) {
        return searchCached<Awaited<ReturnType<typeof searchBusinesses>>[number]>(queryClient, ["discover", "business", "home"], q, ["name", "category", "category_name", "area", "address", "description", "summary"], (v) => typeof v.name === "string" && typeof v.slug === "string");
      }
      throw error;
    }),
    getNextPageParam: (last, pages) => (last.length < DISCOVER_PAGE_SIZE ? undefined : pages.length),
    enabled: segment === "businesses",
    staleTime: 5 * 60 * 1000,
  });

  const people = useInfiniteQuery({
    queryKey: ["discover", "people", q],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => (q.length >= 2 ? (pageParam === 0 ? searchPeople(q) : Promise.resolve([])) : fetchPeopleDirectory(pageParam)),
    getNextPageParam: (last, pages) => (q.length >= 2 || last.length < DISCOVER_PAGE_SIZE ? undefined : pages.length),
    enabled: segment === "people",
    staleTime: 5 * 60 * 1000,
  });

  const active = segment === "businesses" ? businesses : people;
  const items = useMemo(() => (active.data?.pages.flat() ?? []) as Array<{ id: string }>, [active.data]);

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    haptic.select();
    setRefreshing(true);
    try {
      await active.refetch();
    } finally {
      setRefreshing(false);
    }
  }, [active]);

  const header = (
    <View style={styles.listHeader}>
      <Pressable onPress={() => router.push("/map-ai")} accessibilityRole="button" accessibilityLabel="Ask Map AI for directions" style={({ pressed }) => pressed && styles.pressed}>
        <LinearGradient colors={[...tileGradients.teal]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.mapBanner}>
          <Ionicons name="navigate-circle" size={34} color={colors.white} />
          <View style={styles.flex}>
            <AppText variant="subtitle" tone="inverse">
              Not sure where something is?
            </AppText>
            <AppText variant="caption" tone="inverse" style={styles.dim}>
              Ask Map AI for routes, fares and nearby places.
            </AppText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.white} />
        </LinearGradient>
      </Pressable>
      <View style={styles.contentLinks}>
        {[{ label: "What’s New", href: "/whats-new" }, { label: "Announcements", href: "/announcements" }, { label: "Guided tours", href: "/tours" }].map((item) => (
          <Pressable key={item.href} onPress={() => router.push(item.href as never)} accessibilityRole="link" style={styles.contentLink}>
            <AppText variant="small" tone="accent">{item.label}</AppText>
            <Ionicons name="chevron-forward" size={14} color={colors.royalSteel} />
          </Pressable>
        ))}
      </View>
      {segment === "businesses" ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.bleed}>
          <Chip label="All" selected={!category} onPress={() => setCategory("")} />
          {(categories.data ?? []).map((item) => (
            <Chip key={item.slug} label={item.label} selected={category === item.slug} onPress={() => setCategory(item.slug)} />
          ))}
        </ScrollView>
      ) : null}
      {segment === "businesses" && !q && !category ? <View style={styles.bleed}><SponsoredCarousel inset={spacing.lg} /></View> : null}
    </View>
  );

  const empty = active.isPending ? (
    <View>
      <SkeletonRow height={80} />
      <SkeletonRow height={80} />
      <SkeletonRow height={80} />
    </View>
  ) : active.isError ? (
    <ErrorState error={active.error} onRetry={() => void active.refetch()} />
  ) : q ? (
    <EmptyState icon="search-outline" title="No matches" note="Try another name, area or category." actionLabel="Clear search" onAction={() => setQuery("")} />
  ) : segment === "businesses" ? (
    <EmptyState icon="storefront-outline" title="No businesses listed here yet" note={category ? "Nothing in this category yet — try another." : "Local businesses appear here once they’re verified on EPE LAWA."} />
  ) : (
    <EmptyState icon="people-outline" title="No profiles published yet" note="Profiles of notable people from Epe are being researched and verified before they’re published." />
  );

  return (
    <View style={styles.screen}>
      {/* Businesses <-> Who is who by swipe; past the ends, on to Itan / Radio. */}
      <SubTabSwipe section index={segment === "businesses" ? 0 : 1} count={2} onChange={(next) => setSegment(next === 0 ? "businesses" : "people")} header={
      <PageHeader title="Discover" subtitle="Businesses and people of Epe">
        <View style={styles.segments} accessibilityRole="tablist">
          {(["businesses", "people"] as const).map((key) => (
            <Pressable
              key={key}
              onPress={() => setSegment(key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: segment === key }}
              style={[styles.segment, segment === key && styles.segmentOn]}
            >
              <Ionicons name={key === "businesses" ? "storefront" : "people"} size={16} color={segment === key ? colors.white : colors.inkMuted} />
              <AppText variant="small" style={[styles.segmentLabel, { color: segment === key ? colors.white : colors.inkSoft }]}>
                {key === "businesses" ? "Businesses" : "Who is who"}
              </AppText>
            </Pressable>
          ))}
        </View>
        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder={segment === "businesses" ? "Search businesses..." : "Search people..."}
          onFilterPress={segment === "businesses" ? () => setFiltersOpen(true) : undefined}
          filterActive={segment === "businesses" && Boolean(category)}
        />
      </PageHeader>
      }>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (segment === "businesses" ? <BusinessRow business={item as never} highlight={q.length >= 2 ? q : undefined} /> : <PersonRow person={item as never} />)}
        ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={active.isFetchingNextPage ? <SkeletonRow height={80} /> : undefined}
        onEndReached={() => {
          if (active.hasNextPage && !active.isFetchingNextPage && !active.isError) void active.fetchNextPage();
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
        groups={[{ key: "category", label: "Category", options: [{ value: "", label: "All categories" }, ...(categories.data ?? []).map((item) => ({ value: item.slug, label: item.label }))] }]}
        values={{ category }}
        defaults={{ category: "" }}
        onApply={(values) => setCategory(values.category ?? "")}
      />
      {segment === "businesses" ? <Fab icon="add" label="Add business" accessibilityLabel="Add your business to the directory" onPress={() => router.push("/business/submit")} bottom={bottomPadding - spacing.xl + spacing.md} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  dim: { opacity: 0.85 },
  pressed: { opacity: 0.9 },
  segments: { flexDirection: "row", backgroundColor: colors.surface, borderRadius: radius.pill, padding: 4, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  segment: { flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", minHeight: 40, borderRadius: radius.pill },
  segmentOn: { backgroundColor: colors.navy },
  segmentLabel: { fontWeight: "700" },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  listHeader: { gap: spacing.md, marginBottom: spacing.md },
  bleed: { marginHorizontal: -spacing.lg },
  chips: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  mapBanner: { flexDirection: "row", alignItems: "center", gap: spacing.md, borderRadius: radius.lg, paddingVertical: spacing.md, paddingHorizontal: spacing.lg, ...shadow.raised },
  contentLinks: { flexDirection: "row", flexWrap: "wrap", gap: spacing.md },
  contentLink: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 36 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
