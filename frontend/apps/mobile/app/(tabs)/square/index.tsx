import { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow, spacing } from "../../../src/theme";
import { AppText } from "../../../src/components/ui/text";
import { Chip } from "../../../src/components/ui/chip";
import { PageHeader } from "../../../src/components/ui/page-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { TAB_BAR_HEIGHT, useTabContentPadding } from "../../../src/components/ui/tab-bar";
import { ThreadRow } from "../../../src/components/content/directory-cards";
import { SQUARE_PAGE_SIZE, fetchSquareCategories, fetchSquareFeed } from "../../../src/features/community/queries";
import type { SquareThread } from "../../../src/features/community/types";
import { useAuthGate } from "../../../src/lib/auth-intent";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export default function SquareScreen() {
  const router = useRouter();
  const gate = useAuthGate();
  const insets = useSafeAreaInsets();
  const bottomPadding = useTabContentPadding();
  const [categoryId, setCategoryId] = useState<string | null>(null);

  const categories = useQuery({ queryKey: ["square", "categories"], queryFn: fetchSquareCategories, staleTime: 30 * 60 * 1000 });
  const feed = useInfiniteQuery({
    queryKey: ["square", "feed", categoryId],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchSquareFeed(pageParam, categoryId),
    getNextPageParam: (last, pages) => (last.length < SQUARE_PAGE_SIZE ? undefined : pages.length),
  });
  const threads = useMemo(() => feed.data?.pages.flat() ?? [], [feed.data]);
  const activeCategory = categories.data?.find((c) => c.id === categoryId) ?? null;

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await feed.refetch();
    } finally {
      setRefreshing(false);
    }
  }, [feed]);

  const startThread = () => {
    if (gate("/new-thread")) router.push("/new-thread");
  };

  return (
    <View style={styles.screen}>
      <PageHeader title="Village Square" subtitle="Where Epe talks — ask, share and organise">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Chip label="All topics" selected={!categoryId} onPress={() => setCategoryId(null)} role="tab" />
          {(categories.data ?? []).map((category) => (
            <Chip key={category.id} label={category.name} selected={categoryId === category.id} onPress={() => setCategoryId(category.id)} role="tab" />
          ))}
        </ScrollView>
      </PageHeader>

      <FlatList<SquareThread>
        data={threads}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => <ThreadRow thread={item} />}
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
          feed.isPending ? (
            <View>
              <SkeletonRow />
              <SkeletonRow />
              <SkeletonRow />
            </View>
          ) : feed.isError ? (
            <ErrorState error={feed.error} onRetry={() => void feed.refetch()} />
          ) : (
            <EmptyState
              icon="chatbubbles-outline"
              title={activeCategory ? `No discussions in ${activeCategory.name} yet` : "The Square is quiet"}
              note="Start the first conversation — ask a question, share news from your area or rally neighbours."
              actionLabel="Start a discussion"
              onAction={startThread}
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
      />

      <Pressable
        onPress={startThread}
        accessibilityRole="button"
        accessibilityLabel="Start a discussion"
        style={({ pressed }) => [styles.fab, { bottom: Math.max(insets.bottom, spacing.sm) + TAB_BAR_HEIGHT + spacing.lg }, pressed && styles.pressed]}
      >
        <Ionicons name="create-outline" size={20} color={colors.white} />
        <AppText variant="subtitle" tone="inverse">
          New post
        </AppText>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  chips: { gap: spacing.sm, paddingRight: spacing.lg },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  about: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.mist, borderRadius: radius.md, padding: spacing.md, marginBottom: spacing.md },
  fab: {
    position: "absolute",
    right: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.royalSteel,
    paddingHorizontal: spacing.lg,
    height: 52,
    borderRadius: 26,
    ...shadow.raised,
  },
  pressed: { opacity: 0.9, transform: [{ scale: 0.97 }] },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
