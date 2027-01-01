import { Image } from "expo-image";
import { publicMediaUrl } from "../src/lib/media";
/**
 * Notifications: the member's inbox (the same list as the website's
 * Notifications tab) and, on the second tab, which kinds of update appear here
 * and which also buzz the phone. Tapping an item marks it read and opens it.
 */
import { SubTabSwipe } from "../src/components/ui/sub-tab-swipe";
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Switch, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ScrollView } from "../src/components/ui/scroll";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Button } from "../src/components/ui/button";
import { Chip } from "../src/components/ui/chip";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { EmptyState, ErrorState, Skeleton } from "../src/components/ui/state-views";
import { showToast } from "../src/components/ui/dialog";
import { useAuth } from "../src/stores/auth";
import { useAuthGate } from "../src/lib/auth-intent";
import { relativeTime } from "../src/lib/dates";
import { haptic } from "../src/lib/haptics";
import { resolveDeepLink } from "../src/lib/deep-links";
import { PhoneAlertsSection, TurnOnCard } from "../src/features/notifications/push-controls";
import { unreadKey } from "../src/features/notifications/unread";
import {
  INBOX_PAGE, KIND_ICONS, KIND_LABELS, PREFERENCE_GROUPS, fetchInbox, fetchPreferences, markRead, savePreference,
  type InboxItem, type PreferenceKey, type Preferences,
} from "../src/features/notifications/inbox";

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const session = useAuth((state) => state.session);
  const gate = useAuthGate();
  // Settings → Notifications opens straight on "What you get".
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<"inbox" | "settings">(params.tab === "settings" ? "settings" : "inbox");
  const top = insets.top + DETAIL_BAR_HEIGHT + spacing.sm;

  if (!session) {
    return (
      <View style={styles.screen}>
        <DetailHeader title="Notifications" />
        <View style={[styles.center, { paddingTop: top }]}>
          <EmptyState icon="notifications-outline" title="Sign in to see your notifications" note="Replies, messages, followers and decisions on what you submitted appear here." actionLabel="Sign in" onAction={() => gate("/notifications")} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.screen}>
      <DetailHeader title="Notifications" />
      <View style={[styles.tabs, { paddingTop: top }]}>
        <Chip label="Inbox" role="tab" selected={tab === "inbox"} onPress={() => setTab("inbox")} icon="file-tray-outline" />
        <Chip label="What you get" role="tab" selected={tab === "settings"} onPress={() => setTab("settings")} icon="options-outline" />
      </View>
      {/* Inbox <-> What you get by swipe as well as by tap. */}
      <SubTabSwipe index={tab === "inbox" ? 0 : 1} count={2} onChange={(next) => setTab(next === 0 ? "inbox" : "settings")}>
        {tab === "inbox" ? <Inbox userId={session.user.id} bottom={insets.bottom} /> : <Settings userId={session.user.id} bottom={insets.bottom} />}
      </SubTabSwipe>
    </View>
  );
}

function Inbox({ userId, bottom }: { userId: string; bottom: number }) {
  const router = useRouter();
  const client = useQueryClient();
  const inbox = useInfiniteQuery({
    queryKey: ["notifications", userId],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchInbox(pageParam),
    getNextPageParam: (last, pages) => (last.length === INBOX_PAGE ? pages.length : undefined),
    refetchInterval: 60_000,
  });
  const items = inbox.data?.pages.flat() ?? [];
  const unread = items.filter((item) => !item.read_at).length;
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: ["notifications", userId] }), client.invalidateQueries({ queryKey: unreadKey(userId) })]);
  const readAll = useMutation({
    mutationFn: () => markRead(userId),
    onSuccess: () => { haptic.success(); void refresh(); },
    onError: () => showToast("That did not go through. Try again.", { icon: "alert-circle" }),
  });

  const open = (item: InboxItem) => {
    haptic.select();
    if (!item.read_at) void markRead(userId, item.id).then(refresh).catch(() => undefined);
    const route = resolveDeepLink(item.url);
    if (route) router.push(route as never);
  };

  if (inbox.isPending) return <View style={styles.pad}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} height={64} />)}</View>;
  if (inbox.isError) return <ErrorState error={inbox.error} title="Notifications didn’t load" onRetry={() => void inbox.refetch()} />;
  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: bottom + spacing.xxl, gap: spacing.sm }}
      refreshControl={<RefreshControl refreshing={inbox.isRefetching} onRefresh={() => void refresh()} />}
      ListHeaderComponent={
        <>
          <TurnOnCard />
          {unread ? (
            <View style={styles.headRow}>
              <AppText variant="small" tone="muted" style={styles.flex}>{unread} unread</AppText>
              <Button label="Mark all as read" variant="ghost" size="sm" icon="checkmark-done" loading={readAll.isPending} onPress={() => readAll.mutate()} />
            </View>
          ) : null}
        </>
      }
      ListEmptyComponent={<EmptyState icon="notifications-off-outline" title="Nothing yet" note="Replies to your comments, messages, new followers and decisions on what you submitted will appear here." />}
      onEndReached={() => { if (inbox.hasNextPage && !inbox.isFetchingNextPage) void inbox.fetchNextPage(); }}
      onEndReachedThreshold={0.4}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => open(item)}
          accessibilityRole="button"
          accessibilityLabel={`${item.read_at ? "" : "Unread. "}${item.title}. ${item.body}`}
          style={({ pressed }) => [styles.item, !item.read_at && styles.unread, pressed && styles.pressed]}
        >
          <View style={[styles.icon, !item.read_at && styles.iconUnread]}>
            <Ionicons name={(KIND_ICONS[item.kind] ?? "notifications-outline") as keyof typeof Ionicons.glyphMap} size={18} color={item.read_at ? colors.royalSteel : colors.white} />
          </View>
          <View style={styles.flex}>
            <AppText variant="caption">{[KIND_LABELS[item.kind] ?? "Update", relativeTime(item.created_at)].join(" · ")}</AppText>
            <AppText variant="body" style={!item.read_at ? styles.bold : undefined} numberOfLines={2}>{item.title}</AppText>
            <AppText variant="small" tone="muted" numberOfLines={3}>{item.body}</AppText>
            {item.image_key && publicMediaUrl(item.image_key) ? <Image source={{ uri: publicMediaUrl(item.image_key)! }} style={{ width: "100%", height: 150, borderRadius: 10, marginTop: 8 }} contentFit="contain" accessibilityLabel={item.image_alt || "Notification picture"} /> : null}
          </View>
          {!item.read_at ? <View style={styles.dot} accessibilityElementsHidden /> : null}
        </Pressable>
      )}
    />
  );
}

function Settings({ userId, bottom }: { userId: string; bottom: number }) {
  const client = useQueryClient();
  const key = ["notification-preferences", userId] as const;
  const prefs = useQuery({ queryKey: key, queryFn: () => fetchPreferences(userId) });
  const save = useMutation({
    mutationFn: ({ name, value }: { name: PreferenceKey; value: boolean }) => savePreference(userId, name, value),
    onMutate: async ({ name, value }) => {
      await client.cancelQueries({ queryKey: key });
      const before = client.getQueryData<Preferences>(key);
      if (before) client.setQueryData<Preferences>(key, { ...before, [name]: value });
      return { before };
    },
    onError: (_error, _vars, context) => {
      if (context?.before) client.setQueryData(key, context.before);
      showToast("That switch could not be saved. Try again.", { icon: "alert-circle" });
    },
  });

  if (prefs.isPending) return <View style={styles.pad}>{[0, 1, 2].map((i) => <Skeleton key={i} height={72} />)}</View>;
  if (prefs.isError || !prefs.data) return <ErrorState error={prefs.error} title="Your settings didn’t load" onRetry={() => void prefs.refetch()} />;
  const values = prefs.data;
  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: bottom + spacing.xxl, gap: spacing.md }}>
      <PhoneAlertsSection />
      <AppText variant="small" tone="muted">The same switches as on the website. “In the app” puts it in your inbox; “Phone alert” also buzzes your phone.</AppText>
      {PREFERENCE_GROUPS.map((group) => (
        <View key={group.inApp} style={styles.prefCard}>
          <AppText variant="body" style={styles.bold}>{group.title}</AppText>
          <AppText variant="small" tone="muted">{group.note}</AppText>
          <SwitchRow label="In the app" value={values[group.inApp]} onChange={(value) => save.mutate({ name: group.inApp, value })} />
          {group.push ? <SwitchRow label="Phone alert" value={values[group.push]} onChange={(value) => save.mutate({ name: group.push!, value })} /> : null}
        </View>
      ))}
    </ScrollView>
  );
}

function SwitchRow({ label, value, onChange, disabled }: { label: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  return (
    <View style={styles.switchRow}>
      <AppText variant="small" style={styles.flex}>{label}</AppText>
      <Switch value={value} onValueChange={(next) => { haptic.select(); onChange(next); }} disabled={disabled} accessibilityLabel={label} trackColor={{ true: colors.royalSteel, false: colors.hairline }} thumbColor={colors.white} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  center: { flex: 1, justifyContent: "center", paddingHorizontal: spacing.lg },
  tabs: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  pad: { padding: spacing.lg, gap: spacing.sm },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  pressed: { opacity: 0.8 },
  headRow: { flexDirection: "row", alignItems: "center", paddingBottom: spacing.xs },
  item: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start", padding: spacing.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, backgroundColor: colors.surface },
  unread: { backgroundColor: colors.cloud, borderColor: colors.mist },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.mist },
  iconUnread: { backgroundColor: colors.accentFill },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.badgeFill, marginTop: spacing.xs },
  prefCard: { gap: spacing.xs, padding: spacing.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  switchRow: { flexDirection: "row", alignItems: "center", minHeight: 44 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
