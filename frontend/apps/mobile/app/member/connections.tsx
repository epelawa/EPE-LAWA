import { useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Chip } from "../../src/components/ui/chip";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { publicMediaUrl } from "../../src/lib/media";
import { fetchFollowList, type FollowRow } from "../../src/features/community/social";

const PAGE = 50;
const UUID = /^[0-9a-f-]{36}$/i;

/** A member's followers or the members they follow (newest first, 50 at a time). */
export default function ConnectionsScreen() {
  const params = useLocalSearchParams<{ id?: string; name?: string; tab?: string }>();
  const id = typeof params.id === "string" && UUID.test(params.id) ? params.id : "";
  const name = typeof params.name === "string" ? params.name.slice(0, 80) : "Member";
  const [tab, setTab] = useState<"followers" | "following">(params.tab === "following" ? "following" : "followers");
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const list = useInfiniteQuery({
    queryKey: ["member-connections", id, tab],
    queryFn: ({ pageParam }) => fetchFollowList(id, tab, pageParam, PAGE),
    initialPageParam: 0,
    getNextPageParam: (last: FollowRow[], pages) => (last.length === PAGE ? pages.length : undefined),
    enabled: Boolean(id),
  });
  const rows = list.data?.pages.flat() ?? [];

  return (
    <View style={styles.screen}>
      <DetailHeader title={name} />
      <FlatList
        data={rows}
        keyExtractor={(row) => row.user_id}
        contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.md, paddingBottom: insets.bottom + spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.sm }}
        ListHeaderComponent={
          <View style={styles.tabs}>
            <Chip label="Followers" selected={tab === "followers"} onPress={() => setTab("followers")} />
            <Chip label="Following" selected={tab === "following"} onPress={() => setTab("following")} />
          </View>
        }
        ListEmptyComponent={
          list.isLoading ? <>{[0, 1, 2].map((i) => <SkeletonRow key={i} height={64} />)}</>
            : list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} />
            : <EmptyState icon="people-outline" title={tab === "followers" ? "No followers yet" : "Not following anyone yet"} />
        }
        onEndReached={() => { if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage(); }}
        onEndReachedThreshold={0.4}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/member/${item.handle}` as Href)} accessibilityRole="link" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
            <Avatar name={item.display_name || item.handle} uri={publicMediaUrl(item.avatar_key)} size={44} />
            <View style={styles.flex}>
              <AppText variant="subtitle" numberOfLines={1}>{item.display_name || `@${item.handle}`}{item.verified ? " ✓" : ""}</AppText>
              <AppText variant="caption" numberOfLines={1}>@{item.handle}{item.viewer_follows ? " · you follow" : ""}</AppText>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.silver} />
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  tabs: { flexDirection: "row", gap: spacing.sm, marginBottom: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: colors.hairline },
  flex: { flex: 1, gap: 2 },
  pressed: { opacity: 0.75 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
