import { useCallback, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Screen } from "../../../src/components/ui/screen";
import { AppText } from "../../../src/components/ui/text";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { colors, radius, spacing } from "../../../src/theme";
import { relativeTime } from "../../../src/lib/dates";
import { SQUARE_PAGE_SIZE, fetchSquareFeed } from "../../../src/features/community/queries";
import type { SquareThread } from "../../../src/features/community/types";

const SQUARE_STALE_MS = 60_000;

function ThreadRow({ thread }: { thread: SquareThread }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/thread/${encodeURIComponent(thread.slug)}`)}
      style={styles.row}
    >
      <View style={styles.rowTop}>
        {thread.category_label ? (
          <View style={styles.tag}>
            <AppText variant="caption" style={styles.tagText}>
              {thread.category_label}
            </AppText>
          </View>
        ) : null}
        {thread.state === "locked" ? (
          <View style={styles.tag}>
            <AppText variant="caption" style={styles.tagText}>
              Locked
            </AppText>
          </View>
        ) : null}
      </View>
      <AppText variant="title" numberOfLines={2}>
        {thread.title}
      </AppText>
      <AppText variant="caption" style={styles.meta}>
        {[
          thread.post_count == null ? null : `${thread.post_count} ${thread.post_count === 1 ? "post" : "posts"}`,
          thread.last_activity_at ? relativeTime(thread.last_activity_at) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </AppText>
    </Pressable>
  );
}

export default function SquareScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [pages, setPages] = useState(1);
  const [refreshing, setRefreshing] = useState(false);

  const feed = useQuery({
    queryKey: ["square", "feed", pages],
    queryFn: () => fetchSquareFeed(pages - 1),
    staleTime: SQUARE_STALE_MS,
  });

  const items = feed.data ?? [];

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await queryClient.refetchQueries({ queryKey: ["square", "feed"] });
    } finally {
      setRefreshing(false);
    }
  }, [queryClient]);

  return (
    <Screen>
      <FlatList<SquareThread>
        data={items}
        keyExtractor={(thread) => thread.id}
        ListHeaderComponent={
          <View style={styles.header}>
            <AppText variant="headline">Village Square</AppText>
            <AppText variant="caption" style={styles.headerNote}>
              Conversations from across Epe Division
            </AppText>
            <Pressable
              accessibilityRole="button"
              style={styles.composer}
              onPress={() => router.push("/new-thread")}
            >
              <AppText variant="caption" style={styles.composerText}>
                Start a conversation
              </AppText>
            </Pressable>
          </View>
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.forest}
            colors={[colors.forest]}
          />
        }
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          feed.isPending ? (
            <SkeletonRow height={72} />
          ) : feed.isError ? (
            <ErrorState title="The Square could not be loaded" onRetry={() => feed.refetch()} />
          ) : (
            <EmptyState title="No conversations yet" note="Be the first to start one." />
          )
        }
        renderItem={({ item }) => <ThreadRow thread={item} />}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (!feed.isFetching && items.length >= SQUARE_PAGE_SIZE) setPages((current) => current + 1);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  headerNote: {
    color: colors.charcoalMuted,
  },
  composer: {
    alignSelf: "flex-start",
    backgroundColor: colors.forest,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  composerText: {
    color: colors.white,
    fontWeight: "700",
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  row: {
    backgroundColor: colors.white,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
    padding: spacing.md,
    gap: spacing.xs,
  },
  rowTop: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  tag: {
    alignSelf: "flex-start",
    backgroundColor: colors.sand,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  tagText: {
    color: colors.forest,
    fontWeight: "700",
  },
  meta: {
    color: colors.charcoalMuted,
  },
});
