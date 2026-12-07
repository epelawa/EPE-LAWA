import { useCallback, useState, type ReactNode } from "react";
import { Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { ScrollView } from "../../../src/components/ui/scroll";
import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, gradients, radius, spacing, tileGradients } from "../../../src/theme";
import { AppText } from "../../../src/components/ui/text";
import { Avatar } from "../../../src/components/ui/avatar";
import { IconButton } from "../../../src/components/ui/icon-button";
import { SectionHeader } from "../../../src/components/ui/section-header";
import { ItanStrip } from "../../../src/features/itan/strip";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { useTabContentPadding } from "../../../src/components/ui/tab-bar";
import { StoryHero, StoryRow, StoryTile } from "../../../src/components/content/story-cards";
import { BusinessChip, PersonBubble, ThreadRow } from "../../../src/components/content/directory-cards";
import {
  fetchFeaturedBusinesses,
  fetchHomeLatest,
  fetchHomePeople,
  fetchHomeTrending,
  fetchSquarePreview,
  HOME_SQUARE_LIMIT,
} from "../../../src/features/home/queries";
import { useBlockList, withoutBlocked } from "../../../src/features/community/blocks";
import { greeting, todayLabel } from "../../../src/lib/dates";
import { publicMediaUrl } from "../../../src/lib/media";
import { memberName, useAuth, memberAvatarUrl } from "../../../src/stores/auth";
import { useNotificationStore } from "../../../src/features/notifications/store";
import { isActive, useRadioStore } from "../../../src/features/radio/store";
import { stationLabel, stationById } from "../../../src/features/radio/stations";
import { WEATHER_QUERY_KEY, WeatherCard } from "../../../src/components/content/weather-card";
import { haptic } from "../../../src/lib/haptics";
import { LiveStrip } from "../../../src/features/live/live-strip";
import { HomeLive } from "../../../src/features/live/home-live";
import { useDataSaverEnabled } from "../../../src/features/data/saver";
import { WhatsNew } from "../../../src/features/library/whats-new";

const LOGO = require("../../../assets/brand-logo.png");

/**
 * One home section: owns its own loading, error and empty state, so a slow or
 * failing source never blanks the whole dashboard.
 */
function Section<T>({
  state,
  ready = true,
  isEmpty,
  empty,
  children,
}: {
  state: UseQueryResult<T>;
  isEmpty: (data: T) => boolean;
  /** What this section shows when it has nothing: its own words, icon and next step. */
  empty: { title: string; note: string; icon: keyof typeof Ionicons.glyphMap; actionLabel?: string; onAction?: () => void };
  children: (data: T) => ReactNode;
  /** False while something this section depends on (such as the block list) is loading. */
  ready?: boolean;
}) {
  // Data is here but something it depends on (the block list) is not: keep showing the loading row.
  if (state.data !== undefined && !ready) return <SkeletonRow height={96} />;
  if (state.data !== undefined) {
    return isEmpty(state.data) ? (
      <EmptyState title={empty.title} note={empty.note} icon={empty.icon} actionLabel={empty.actionLabel} onAction={empty.onAction} />
    ) : (
      <>{children(state.data)}</>
    );
  }
  return state.isPending ? <SkeletonRow height={state.fetchStatus === "paused" ? 72 : 96} /> : state.isError ? (
    <ErrorState error={state.error} onRetry={() => void state.refetch()} />
  ) : null;
}

const HOME_SECTIONS = ["latest", "trending", "square", "businesses", "people"] as const;

const SHORTCUTS = [
  { key: "live", label: "Live", note: "Watch & past shows", icon: "videocam", colors: ["#D63B3B", "#8E1F1F"], href: "/live" },
  { key: "map", label: "Map AI", note: "Find your way", icon: "navigate", colors: tileGradients.blue, href: "/map-ai" },
  { key: "radio", label: "Radio", note: "Listen live", icon: "radio", colors: tileGradients.orange, href: "/(tabs)/radio" },
  { key: "square", label: "Square", note: "Join the talk", icon: "chatbubbles", colors: tileGradients.green, href: "/(tabs)/square" },
  { key: "discover", label: "Discover", note: "Local places", icon: "compass", colors: tileGradients.purple, href: "/(tabs)/discover" },
] as const;

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomPadding = useTabContentPadding();
  const client = useQueryClient();
  const session = useAuth((s) => s.session);
  const profile = useAuth((s) => s.profile);
  const pushEnabled = useNotificationStore((s) => s.enabled);
  const openNotifications = useNotificationStore((s) => s.openModal);
  const radio = useRadioStore();
  const [refreshing, setRefreshing] = useState(false);
  // Data Saver: no timed re-ranking in the background (pull to refresh still works).
  const saver = useDataSaverEnabled();

  const latest = useQuery({ queryKey: ["home", "latest"], queryFn: () => fetchHomeLatest() });
  // Latest stories ranked by views, comments and likes; re-ranked every 5 minutes while the app is open.
  const trending = useQuery({ queryKey: ["home", "trending"], queryFn: () => fetchHomeTrending(), staleTime: 5 * 60 * 1000, refetchInterval: saver ? false : 5 * 60 * 1000 });
  // A few extra are fetched so the preview stays full when some come from members you blocked.
  const square = useQuery({ queryKey: ["home", "square", "wide"], queryFn: () => fetchSquarePreview(10) });
  // Conversations started by members you blocked are left out here too.
  const blockList = useBlockList();
  const visibleThreads = <T extends { author_id?: string | null }>(items: T[]): T[] => withoutBlocked(items, blockList.ids).slice(0, HOME_SQUARE_LIMIT);
  const squareHasThreads = (square.data?.length ?? 0) > 0;
  const businesses = useQuery({ queryKey: ["home", "businesses"], queryFn: () => fetchFeaturedBusinesses() });
  const people = useQuery({ queryKey: ["home", "people"], queryFn: () => fetchHomePeople() });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([...HOME_SECTIONS.map((section) => client.refetchQueries({ queryKey: ["home", section] })), client.refetchQueries({ queryKey: WEATHER_QUERY_KEY })]);
    } finally {
      setRefreshing(false);
    }
  }, [client]);

  const radioPlaying = isActive(radio.status);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingBottom: bottomPadding }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.white} colors={[colors.royalSteel]} progressViewOffset={insets.top} />}
      showsVerticalScrollIndicator={false}
    >
      {/* Masthead */}
      <LinearGradient colors={[...gradients.hero]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.masthead, { paddingTop: insets.top + spacing.md }]}>
        <View style={styles.mastRow}>
          <View style={styles.logoChip}>
            <Image source={LOGO} style={styles.logo} contentFit="contain" accessibilityLabel="EPE LAWA" />
          </View>
          <View style={styles.flex} />
          <IconButton icon={pushEnabled ? "notifications" : "notifications-outline"} label="Notifications" tone="glass" dot={!pushEnabled} onPress={openNotifications} />
          <Pressable
            onPress={() => router.push(session ? "/(tabs)/me" : "/auth/sign-in")}
            accessibilityRole="button"
            accessibilityLabel={session ? "Your account" : "Sign in"}
            style={styles.avatarButton}
          >
            {session ? (
              <Avatar name={memberName(session, profile)} uri={memberAvatarUrl(session, profile)} size={40} />
            ) : (
              <View style={styles.guest}>
                <Ionicons name="person-outline" size={20} color={colors.white} />
              </View>
            )}
          </Pressable>
        </View>
        <View style={styles.greeting}>
          <AppText variant="label" tone="inverseMuted">
            {todayLabel()}
          </AppText>
          <AppText variant="display" tone="inverse">
            {greeting()}
            {session ? `, ${memberName(session, profile).split(" ")[0]}` : ""}
          </AppText>
          <AppText variant="body" tone="inverseMuted">
            Here’s what’s happening across Epe Division today.
          </AppText>
        </View>

        <View style={styles.shortcuts}>
          {SHORTCUTS.map((item) => (
            <Pressable
              key={item.key}
              onPress={() => { haptic.tap(); if (item.key === "map" || item.key === "live") router.push(item.href); else router.navigate(item.href); }}
              accessibilityRole="button"
              accessibilityLabel={`${item.label}: ${item.note}`}
              style={({ pressed }) => [styles.shortcut, pressed && styles.pressed]}
            >
              <LinearGradient colors={[...item.colors]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.shortcutIcon}>
                <Ionicons name={item.icon} size={20} color={colors.white} />
              </LinearGradient>
              <AppText variant="caption" tone="inverse" style={styles.shortcutLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2}>
                {item.label}
              </AppText>
            </Pressable>
          ))}
        </View>
      </LinearGradient>

      <View style={styles.body}>
        {/* Live News: on-air card + breaking ticker (hidden when there is nothing to say) */}
        <HomeLive />
        <LiveStrip />
        <WhatsNew />

        {/* Weather in Epe (hides itself when unavailable) */}
        <WeatherCard />

        {/* Latest stories */}
        <View style={styles.section}>
          <SectionHeader title="Latest stories" actionLabel="All news" onAction={() => router.navigate("/(tabs)/news")} />
          <Section state={latest} isEmpty={(items) => items.length === 0} empty={{ icon: "newspaper-outline", title: "No stories published yet", note: "New stories from Epe will appear here as soon as the newsroom publishes them.", actionLabel: "Listen to the radio", onAction: () => router.navigate("/(tabs)/radio") }}>
            {(items) => (
              <View style={styles.stack}>
                <StoryHero story={items[0]!} />
                {items.length > 1 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail} style={styles.bleed}>
                    {items.slice(1).map((story) => (
                      <StoryTile key={story.id} story={story} />
                    ))}
                  </ScrollView>
                ) : null}
              </View>
            )}
          </Section>
        </View>

        {/* Itan Ilu Mi (hides itself until a story is published) */}
        <ItanStrip />

        {/* Trending now */}
        <View style={styles.section}>
          <SectionHeader title="Trending now" />
          <Section state={trending} isEmpty={(items) => items.length === 0} empty={{ icon: "flame-outline", title: "Nothing trending yet", note: "The stories readers open, like and discuss most this week will rank here." }}>
            {(items) => (
              <View style={styles.panel}>
                {items.map((story, index) => (
                  <StoryRow key={story.id} story={story} rank={index + 1} />
                ))}
              </View>
            )}
          </Section>
        </View>

        {/* EPE LAWA Radio */}
        <Pressable onPress={() => router.navigate("/(tabs)/radio")} accessibilityRole="button" accessibilityLabel="Open EPE LAWA Radio" style={({ pressed }) => [styles.section, pressed && styles.pressed]}>
          <LinearGradient colors={[...tileGradients.orange]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.radioCard}>
            <View style={styles.flex}>
              <AppText variant="label" tone="inverse" style={styles.dim}>
                {radioPlaying ? "On air now" : "Listen live"}
              </AppText>
              <AppText variant="title" tone="inverse">
                EPE LAWA Radio
              </AppText>
              <AppText variant="small" tone="inverse" style={styles.dim} numberOfLines={1}>
                {radio.started ? stationLabel(stationById(radio.stationId)) : "Radio Lagos, Guts FM and Eagle FM"}
              </AppText>
            </View>
            <Pressable
              onPress={() => {
                haptic.tap();
                if (radioPlaying) radio.pause();
                else void radio.play();
              }}
              accessibilityRole="button"
              accessibilityLabel={radioPlaying ? "Pause radio" : "Play radio"}
              style={styles.playButton}
            >
              <Ionicons name={radioPlaying ? "pause" : "play"} size={24} color={colors.navy} style={radioPlaying ? undefined : { marginLeft: 3 }} />
            </Pressable>
          </LinearGradient>
        </Pressable>

        {/* Village Square */}
        <View style={styles.section}>
          <SectionHeader title="Village Square" actionLabel="Open" onAction={() => router.navigate("/(tabs)/square")} />
          <Section
            state={square}
            ready={blockList.ready}
            isEmpty={(items) => visibleThreads(items).length === 0}
            empty={{ icon: "chatbubbles-outline",
              title: squareHasThreads ? "Nothing new to show here" : "The Square is quiet",
              note: squareHasThreads ? "The latest conversations are from members you blocked. Open the Square to see the rest." : "No one has started a conversation yet. Ask a question or share news from your street.",
              actionLabel: "Open the Square",
              onAction: () => router.navigate("/(tabs)/square"),
            }}
          >
            {(items) => (
              <View style={styles.list}>
                {visibleThreads(items).map((thread) => (
                  <ThreadRow key={thread.id} thread={thread} />
                ))}
              </View>
            )}
          </Section>
        </View>

        {/* Map AI */}
        <Pressable onPress={() => router.push("/map-ai")} accessibilityRole="button" accessibilityLabel="Ask Map AI" style={({ pressed }) => [styles.section, pressed && styles.pressed]}>
          <LinearGradient colors={[...tileGradients.blue]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.mapCard}>
            <View style={styles.mapIcon}>
              <Ionicons name="sparkles" size={22} color={colors.white} />
            </View>
            <View style={styles.flex}>
              <AppText variant="title" tone="inverse">
                Map AI
              </AppText>
              <AppText variant="small" tone="inverseMuted">
                Ask how to get anywhere in Epe — routes, fares and places, in English, Yorùbá or Pidgin.
              </AppText>
            </View>
            <Ionicons name="arrow-forward" size={20} color={colors.white} />
          </LinearGradient>
        </Pressable>

        {/* Featured businesses */}
        <View style={styles.section}>
          <SectionHeader title="Featured businesses" actionLabel="See all" onAction={() => router.navigate("/(tabs)/discover")} />
          <Section state={businesses} isEmpty={(items) => items.length === 0} empty={{ icon: "storefront-outline", title: "No featured businesses yet", note: "Verified local businesses will be featured here. Own one? List it free.", actionLabel: "List a business", onAction: () => router.push("/business/submit") }}>
            {(items) => (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail} style={styles.bleed}>
                {items.map((business) => (
                  <BusinessChip key={business.id} business={business} />
                ))}
              </ScrollView>
            )}
          </Section>
        </View>

        {/* Who is who */}
        <View style={styles.section}>
          <SectionHeader title="Who is who" actionLabel="Directory" onAction={() => router.navigate({ pathname: "/(tabs)/discover", params: { tab: "people" } })} />
          <Section state={people} isEmpty={(items) => items.length === 0} empty={{ icon: "people-outline", title: "No profiles published yet", note: "Profiles of notable people from Epe are being researched and verified before they appear here." }}>
            {(items) => (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail} style={styles.bleed}>
                {items.map((person) => (
                  <PersonBubble key={person.id} person={person} />
                ))}
              </ScrollView>
            )}
          </Section>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  pressed: { opacity: 0.9, transform: [{ scale: 0.985 }] },
  dim: { opacity: 0.85 },
  masthead: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    borderBottomLeftRadius: radius.xl + 6,
    borderBottomRightRadius: radius.xl + 6,
    gap: spacing.lg,
  },
  mastRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  logoChip: { backgroundColor: colors.white, borderRadius: radius.md, paddingHorizontal: spacing.sm, paddingVertical: 4 },
  logo: { width: 78, height: 44 },
  avatarButton: { borderRadius: 22, borderWidth: 2, borderColor: "rgba(255,255,255,0.35)" },
  guest: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.14)" },
  greeting: { gap: spacing.xs },
  shortcuts: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm },
  shortcut: {
    flex: 1,
    alignItems: "center",
    gap: spacing.xs,
    minWidth: 0,
    paddingVertical: spacing.md,
    paddingHorizontal: 2,
    borderRadius: radius.lg,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255,255,255,0.16)",
  },
  shortcutIcon: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  shortcutLabel: { fontWeight: "700" },
  body: { paddingHorizontal: spacing.lg, paddingTop: spacing.xl, gap: spacing.xl },
  section: {},
  stack: { gap: spacing.md },
  bleed: { marginHorizontal: -spacing.lg },
  rail: { paddingHorizontal: spacing.lg, gap: spacing.md },
  list: { gap: spacing.sm },
  panel: { backgroundColor: colors.white, borderRadius: radius.lg, paddingHorizontal: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  radioCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, borderRadius: radius.xl },
  playButton: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.white, alignItems: "center", justifyContent: "center" },
  mapCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, borderRadius: radius.xl },
  mapIcon: { width: 46, height: 46, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.16)", alignItems: "center", justifyContent: "center" },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
