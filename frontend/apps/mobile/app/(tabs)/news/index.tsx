import { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { Screen } from "../../../src/components/ui/screen";
import { AppText } from "../../../src/components/ui/text";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { colors, radius, spacing } from "../../../src/theme";
import { fetchBreakingNews, fetchNewsFeed, NEWS_PAGE_SIZE } from "../../../src/features/news/queries";
import type { NewsListItem } from "../../../src/features/news/types";
import { relativeTime } from "../../../src/lib/dates";

/**
 * The mobile newsroom: a lead story told as one full-bleed hero with the
 * headline carried on a midnight gradient, then a fast thumb-and-headline
 * stream. Deliberately not the website's grid of panels — this is a
 * phone-first reading stack built for one hand and weak networks.
 */

function BreakingTicker({ items }: { items: NewsListItem[] }) {
  if (items.length === 0) return null;
  const item = items[0];
  return (
    <View style={styles.ticker} accessibilityLabel="Breaking news">
      <View style={styles.tickerTag}>
        <View style={styles.tickerDot} />
        <AppText variant="caption" style={styles.tickerTagText}>
          LIVE
        </AppText>
      </View>
      <AppText variant="caption" style={styles.tickerText} numberOfLines={1}>
        {item.title}
      </AppText>
    </View>
  );
}

function openArticle(router: ReturnType<typeof useRouter>, slug: string) {
  router.push({ pathname: "/article/[slug]", params: { slug } });
}

function HeroStory({ item }: { item: NewsListItem }) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => openArticle(router, item.slug)}
      accessibilityRole="button"
      accessibilityLabel={`Top story: ${item.title}`}
      style={styles.hero}
    >
      {item.cover_url ? (
        <Image
          source={{ uri: item.cover_url }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          accessibilityLabel={item.cover_alt ?? item.title}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.heroBackdrop]} />
      )}
      <LinearGradient
        colors={["transparent", "rgba(10, 16, 35, 0.92)"]}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.heroBody}>
        {item.category_label ? (
          <View style={styles.heroCategory}>
            <AppText variant="caption" style={styles.heroCategoryText}>
              {item.category_label.toUpperCase()}
            </AppText>
          </View>
        ) : null}
        <AppText variant="headline" style={styles.heroTitle} numberOfLines={3}>
          {item.title}
        </AppText>
        <View style={styles.heroMeta}>
          <Ionicons name="time-outline" size={12} color={colors.iceBlue} />
          <AppText variant="caption" style={styles.heroMetaText}>
            {relativeTime(item.published_at)}
          </AppText>
        </View>
      </View>
    </Pressable>
  );
}

function StoryRow({ item }: { item: NewsListItem }) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => openArticle(router, item.slug)}
      accessibilityRole="button"
      accessibilityLabel={item.title}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={styles.rowBody}>
        {item.category_label ? (
          <AppText variant="caption" style={styles.rowCategory}>
            {item.category_label.toUpperCase()}
          </AppText>
        ) : null}
        <AppText variant="title" style={styles.rowTitle} numberOfLines={2}>
          {item.title}
        </AppText>
        <AppText variant="caption" style={styles.rowMeta}>
          {[item.author_name, relativeTime(item.published_at)].filter(Boolean).join(" · ")}
        </AppText>
      </View>
      {item.cover_url ? (
        <Image
          source={{ uri: item.cover_url }}
          style={styles.rowThumb}
          contentFit="cover"
          recyclingKey={item.slug}
          accessibilityLabel={item.cover_alt ?? item.title}
        />
      ) : null}
    </Pressable>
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

  const [lead, ...rest] = rows;
  const isExhausted = (feed.data?.length ?? 0) < NEWS_PAGE_SIZE;

  const refresh = useCallback(async () => {
    setPages(1);
    await Promise.all([
      queryClient.refetchQueries({ queryKey: ["news", "feed"] }),
      queryClient.refetchQueries({ queryKey: ["news", "breaking"] }),
    ]);
  }, [queryClient]);

  const renderRow = useCallback(
    ({ item }: { item: NewsListItem }) => <StoryRow item={item} />,
    [],
  );

  return (
    <Screen>
      <FlatList
        data={rest}
        keyExtractor={(item) => item.slug}
        renderItem={renderRow}
        ListHeaderComponent={
          <>
            <BreakingTicker items={breaking.data ?? []} />
            {lead ? <HeroStory item={lead} /> : null}
          </>
        }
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
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (!feed.isFetching && !isExhausted) setPages((p) => p + 1);
        }}
        refreshControl={
          <RefreshControl
            refreshing={feed.isRefetching}
            onRefresh={() => void refresh()}
            tintColor={colors.cobalt}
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
  pressed: { opacity: 0.85 },
  ticker: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.white,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  tickerTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.danger,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  tickerDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.white },
  tickerTagText: { color: colors.white, fontWeight: "700" },
  tickerText: { flex: 1, color: colors.ink, fontWeight: "600" },
  hero: {
    height: 300,
    borderRadius: radius.card,
    overflow: "hidden",
    justifyContent: "flex-end",
  },
  heroBackdrop: { backgroundColor: colors.navy },
  heroBody: { padding: spacing.lg, gap: spacing.xs },
  heroCategory: { alignSelf: "flex-start", backgroundColor: colors.cobalt, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  heroCategoryText: { color: colors.white, fontWeight: "700" },
  heroTitle: { color: colors.white },
  heroMeta: { flexDirection: "row", alignItems: "center", gap: 4 },
  heroMetaText: { color: colors.iceBlue },
  row: {
    flexDirection: "row",
    gap: spacing.md,
    backgroundColor: colors.white,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
    padding: spacing.md,
  },
  rowBody: { flex: 1, gap: spacing.xs },
  rowCategory: { color: colors.royalSteel, fontWeight: "700" },
  rowTitle: { color: colors.ink },
  rowMeta: { color: colors.inkMuted, marginTop: 2 },
  rowThumb: { width: 84, height: 84, borderRadius: radius.md, backgroundColor: colors.mist },
  separator: { height: spacing.sm },
});
