import { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { Screen } from "../../../src/components/ui/screen";
import { AppText } from "../../../src/components/ui/text";
import { Card } from "../../../src/components/ui/card";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { colors, radius, spacing } from "../../../src/theme";
import { fetchBreakingNews, fetchNewsFeed, NEWS_PAGE_SIZE } from "../../../src/features/news/queries";
import type { NewsListItem } from "../../../src/features/news/types";
import { relativeTime } from "../../../src/lib/dates";

function BreakingStrip({ items }: { items: NewsListItem[] }) {
  if (items.length === 0) return null;
  return (
    <View style={styles.breakingWrap} accessibilityLabel="Breaking news">
      {items.slice(0, 3).map((item) => (
        <View key={item.id} style={styles.breakingRow}>
          <View style={styles.breakingTag}>
            <AppText variant="caption" style={styles.breakingTagText}>
              BREAKING
            </AppText>
          </View>
          <AppText variant="title" style={styles.breakingTitle} numberOfLines={2}>
            {item.title}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function ArticleCard({ item }: { item: NewsListItem }) {
  return (
    <Card>
      {item.cover_url ? (
        <Image
          source={{ uri: item.cover_url }}
          style={styles.cover}
          contentFit="cover"
          recyclingKey={item.slug}
          accessibilityLabel={item.cover_alt ?? item.title}
        />
      ) : null}
      <View style={styles.cardBody}>
        {item.category_label ? (
          <AppText variant="caption" style={styles.category}>
            {item.category_label}
          </AppText>
        ) : null}
        <AppText variant="headline">{item.title}</AppText>
        {item.summary ? (
          <AppText variant="body" style={styles.summary} numberOfLines={3}>
            {item.summary}
          </AppText>
        ) : null}
        <AppText variant="caption" style={styles.meta}>
          {[item.author_name, relativeTime(item.published_at)].filter(Boolean).join(" · ")}
        </AppText>
      </View>
    </Card>
  );
}

export default function NewsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pages, setPages] = useState(1);

  const feed = useQuery({
    queryKey: ["news", "feed", pages],
    queryFn: () => fetchNewsFeed((pages - 1) * NEWS_PAGE_SIZE),
  });

  const breaking = useQuery({
    queryKey: ["news", "breaking"],
    queryFn: () => fetchBreakingNews(),
    staleTime: 60_000,
  });

  const rows = useMemo(() => {
    const seen = new Set<string>();
    const list: NewsListItem[] = [];
    for (const page of feed.data ?? []) {
      if (seen.has(page.slug)) continue;
      seen.add(page.slug);
      list.push(page);
    }
    return list;
  }, [feed.data]);

  const isExhausted = (feed.data?.length ?? 0) < NEWS_PAGE_SIZE;

  const refresh = useCallback(async () => {
    setPages(1);
    await Promise.all([
      queryClient.refetchQueries({ queryKey: ["news", "feed"] }),
      queryClient.refetchQueries({ queryKey: ["news", "breaking"] }),
    ]);
  }, [queryClient]);

  const renderRow = useCallback(
    ({ item }: { item: NewsListItem }) => (
      <Pressable
        onPress={() => router.push({ pathname: "/article/[slug]", params: { slug: item.slug } })}
        accessibilityRole="button"
        accessibilityLabel={item.title}
      >
        <ArticleCard item={item} />
      </Pressable>
    ),
    [router],
  );

  return (
    <Screen>
      <FlatList
        data={rows}
        keyExtractor={(item) => item.slug}
        renderItem={renderRow}
        ListHeaderComponent={<BreakingStrip items={breaking.data ?? []} />}
        ListEmptyComponent={
          feed.isError ? (
            <ErrorState
              title="News could not be loaded"
              note="Check your connection and try again."
              onRetry={() => void refresh()}
            />
          ) : feed.isLoading ? (
            <View style={styles.skeletons}>
              {[0, 1, 2].map((i) => (
                <SkeletonRow key={i} />
              ))}
            </View>
          ) : (
            <EmptyState
              title="No published stories yet"
              note="Published news from the EPE LAWA newsroom appears here."
            />
          )
        }
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (!feed.isFetching && !isExhausted) setPages((p) => p + 1);
        }}
        refreshControl={
          <RefreshControl
            refreshing={feed.isRefetching}
            onRefresh={() => void refresh()}
            tintColor={colors.forest}
          />
        }
        contentContainerStyle={styles.list}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md, paddingBottom: spacing.xl },
  skeletons: { gap: spacing.md },
  breakingWrap: { gap: spacing.sm, marginBottom: spacing.sm },
  breakingRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  breakingTag: {
    backgroundColor: colors.danger,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  breakingTagText: { color: colors.ivory },
  breakingTitle: { flex: 1, color: colors.forest },
  cover: {
    width: "100%",
    aspectRatio: 16 / 9,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
  },
  cardBody: { gap: spacing.xs, padding: spacing.md },
  category: { color: colors.forest },
  summary: { color: colors.charcoalMuted },
  meta: { color: colors.charcoalMuted, marginTop: 2 },
});
