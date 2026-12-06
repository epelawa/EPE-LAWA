import { useEffect, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { SearchBar } from "../../src/components/ui/search-bar";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../../src/components/ui/state-views";
import { useAuth } from "../../src/stores/auth";
import { useAuthGate } from "../../src/lib/auth-intent";
import { publicMediaUrl } from "../../src/lib/media";
import { relativeTime } from "../../src/lib/dates";
import { rows, supabase } from "../../src/lib/supabase";
import { cleanSearch } from "../../src/features/community/chat";
import { fetchInbox, INBOX_KEY, UNREAD_KEY, type InboxRow } from "../../src/features/community/social";
import { usePrivateTopic } from "../../src/features/community/social-live";

type Hit = { user_id: string; handle: string; display_name: string | null; avatar_key: string | null };

/** Private conversations, newest first, with a member search to start a new one. */
export default function InboxScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const gate = useAuthGate();
  const userId = useAuth((s) => s.session?.user.id ?? null);
  const [find, setFind] = useState("");
  const term = cleanSearch(find.replace(/^@/, ""));

  useEffect(() => { if (!userId) gate("/messages"); }, [gate, userId]);

  const inbox = useQuery({ queryKey: [...INBOX_KEY, userId], queryFn: () => fetchInbox(), enabled: Boolean(userId), staleTime: 15_000 });
  const hits = useQuery({
    queryKey: ["member-search", term],
    queryFn: () => rows<Hit>("member_search", supabase().from("profiles").select("user_id,handle,display_name,avatar_key").is("deleted_at", null)
      .or(`handle.ilike.%${term.toLowerCase()}%,display_name.ilike.%${term}%`).limit(12)),
    enabled: Boolean(userId) && term.length >= 2,
    staleTime: 60_000,
  });

  usePrivateTopic(userId ? `dm-user:${userId}` : null, ["inbox"], () => {
    void client.invalidateQueries({ queryKey: INBOX_KEY });
    void client.invalidateQueries({ queryKey: UNREAD_KEY });
  });

  const people = (hits.data ?? []).filter((hit) => hit.user_id !== userId);
  const list = inbox.data ?? [];

  return (
    <View style={styles.screen}>
      <DetailHeader title="Messages" />
      <FlatList
        data={term.length >= 2 ? [] : list}
        keyExtractor={(row: InboxRow) => row.conversation_id}
        refreshControl={<RefreshControl refreshing={inbox.isRefetching} onRefresh={() => void inbox.refetch()} progressViewOffset={insets.top + DETAIL_BAR_HEIGHT} />}
        contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.md, paddingBottom: insets.bottom + spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.sm }}
        ListHeaderComponent={
          <View style={styles.head}>
            <SearchBar value={find} onChangeText={setFind} placeholder="Find a member to message" />
            {term.length >= 2 ? (
              hits.isLoading ? <SkeletonRow height={56} />
                : people.length ? people.map((hit) => (
                  <Pressable key={hit.user_id} onPress={() => router.push(`/member/${hit.handle}` as Href)} accessibilityRole="link" style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                    <Avatar name={hit.display_name || hit.handle} uri={publicMediaUrl(hit.avatar_key)} size={44} />
                    <View style={styles.flex}>
                      <AppText variant="subtitle" numberOfLines={1}>{hit.display_name || `@${hit.handle}`}</AppText>
                      <AppText variant="caption">@{hit.handle} · open profile to message</AppText>
                    </View>
                  </Pressable>
                ))
                : <AppText variant="small" tone="muted">No members match “{term}”.</AppText>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          term.length >= 2 ? undefined
            : !userId ? <EmptyState icon="lock-closed-outline" title="Sign in to see your messages" actionLabel="Sign in" onAction={() => gate("/messages")} />
            : inbox.isLoading ? <>{[0, 1, 2].map((i) => <SkeletonRow key={i} height={72} />)}</>
            : inbox.isError ? <ErrorState error={inbox.error} onRetry={() => void inbox.refetch()} />
            : <EmptyState icon="chatbubbles-outline" title="No conversations yet" note="Open a member's profile and tap Message, or search above." actionLabel="Visit the Village Square" onAction={() => router.push("/(tabs)/square" as Href)} />
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/messages/${item.conversation_id}` as Href)} accessibilityRole="link" accessibilityLabel={`${item.other_name}${item.unread ? `, ${item.unread} unread` : ""}`} style={({ pressed }) => [styles.row, item.unread ? styles.unreadRow : null, pressed && styles.pressed]}>
            <Avatar name={item.other_name} uri={publicMediaUrl(item.other_avatar_key)} size={48} />
            <View style={styles.flex}>
              <View style={styles.titleRow}>
                <AppText variant="subtitle" numberOfLines={1} style={styles.flex}>{item.other_name}{item.other_verified ? " ✓" : ""}</AppText>
                <AppText variant="caption">{relativeTime(item.last_message_at)}</AppText>
              </View>
              <View style={styles.titleRow}>
                <AppText variant="small" tone={item.unread ? "default" : "muted"} numberOfLines={1} style={[styles.flex, item.unread ? styles.bold : null]}>
                  {item.blocked ? "Blocked · " : ""}{item.last_body ? `${item.last_from_me ? "You: " : ""}${item.last_body}` : "No messages yet"}
                </AppText>
                {item.muted ? <Ionicons name="notifications-off-outline" size={14} color={colors.inkMuted} /> : null}
                {item.unread ? <View style={styles.badge}><AppText variant="label" tone="inverse">{item.unread > 99 ? "99+" : item.unread}</AppText></View> : null}
              </View>
            </View>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  head: { gap: spacing.sm, marginBottom: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.white, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: colors.hairline },
  unreadRow: { borderColor: colors.cobalt, backgroundColor: colors.mist },
  titleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  flex: { flex: 1, gap: 2 },
  bold: { fontWeight: "700" },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.cobalt, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.75 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
