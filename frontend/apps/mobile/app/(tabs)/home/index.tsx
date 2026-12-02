import { useCallback, useState, type ReactNode } from "react";
import { Image } from "expo-image";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Screen } from "../../../src/components/ui/screen";
import { AppText } from "../../../src/components/ui/text";
import { Card } from "../../../src/components/ui/card";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { colors, radius, spacing } from "../../../src/theme";
import { publicMediaUrl } from "../../../src/lib/media";
import { relativeTime } from "../../../src/lib/dates";
import {
  fetchFeaturedBusinesses,
  fetchHomeLatest,
  fetchHomePeople,
  fetchHomeTrending,
  fetchSquarePreview,
} from "../../../src/features/home/queries";
import type { HomeBusiness, HomePerson, HomeStory, HomeThread } from "../../../src/features/home/types";

const HOME_STALE_MS = 5 * 60 * 1000;

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
}

function SectionHeader({ label, actionLabel, onAction }: { label: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <View style={styles.sectionHeader}>
      <AppText variant="headline">{label}</AppText>
      {actionLabel && onAction ? (
        <Pressable onPress={onAction} hitSlop={12} accessibilityRole="button">
          <AppText variant="caption" style={styles.sectionAction}>
            {actionLabel}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** One dashboard section with its own loading, empty and error states. */
function Section({
  label,
  actionLabel,
  onAction,
  state,
  children,
}: {
  label: string;
  actionLabel?: string;
  onAction?: () => void;
  state: { isPending: boolean; isError: boolean; refetch: () => void; data: unknown[] | undefined };
  children: ReactNode;
}) {
  const count = state.data?.length ?? 0;
  return (
    <View style={styles.section}>
      <SectionHeader label={label} actionLabel={actionLabel} onAction={onAction} />
      {state.isPending ? <SkeletonRow height={96} /> : null}
      {!state.isPending && state.isError ? (
        <ErrorState title="Could not load this section" onRetry={() => state.refetch()} />
      ) : null}
      {!state.isPending && !state.isError && count === 0 ? <EmptyState title="Nothing here yet" /> : null}
      {!state.isPending && !state.isError && count > 0 ? children : null}
    </View>
  );
}

function StoryCard({ story }: { story: HomeStory }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/article/${encodeURIComponent(story.slug)}`)}
      style={styles.halfCard}
    >
      <Card>
        {story.cover_url ? (
          <Image
            source={{ uri: story.cover_url }}
            style={styles.cover}
            contentFit="cover"
            recyclingKey={story.slug}
            accessibilityLabel={story.cover_alt ?? story.title}
          />
        ) : null}
        <View style={styles.cardBody}>
          {story.category_label ? (
            <AppText variant="caption" style={styles.category}>
              {story.category_label}
            </AppText>
          ) : null}
          <AppText variant="title" numberOfLines={3}>
            {story.title}
          </AppText>
          <AppText variant="caption" style={styles.meta}>
            {[story.author_name, story.published_at ? relativeTime(story.published_at) : null]
              .filter(Boolean)
              .join(" · ")}
          </AppText>
        </View>
      </Card>
    </Pressable>
  );
}

function TrendingRow({ story, rank }: { story: HomeStory; rank: number }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/article/${encodeURIComponent(story.slug)}`)}
      style={styles.trendingRow}
    >
      <View style={styles.rankBadge}>
        <AppText variant="caption" style={styles.rankText}>
          {rank}
        </AppText>
      </View>
      <View style={styles.trendingCopy}>
        <AppText variant="title" numberOfLines={2}>
          {story.title}
        </AppText>
        <AppText variant="caption" style={styles.meta}>
          {typeof story.views === "number" ? `${story.views.toLocaleString()} reads` : ""}
        </AppText>
      </View>
    </Pressable>
  );
}

function ThreadRow({ thread }: { thread: HomeThread }) {
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push("/(tabs)/square")}
      style={styles.threadRow}
    >
      <AppText variant="title" numberOfLines={2}>
        {thread.title}
      </AppText>
      <AppText variant="caption" style={styles.meta}>
        {[thread.category_label, thread.post_count == null ? null : `${thread.post_count} posts`]
          .filter(Boolean)
          .join(" · ")}
      </AppText>
    </Pressable>
  );
}

function BusinessCard({ business }: { business: HomeBusiness }) {
  const router = useRouter();
  const logo = publicMediaUrl(business.logo_key);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push("/(tabs)/discover")}
      style={styles.railCard}
    >
      <Card>
        {logo ? (
          <Image source={{ uri: logo }} style={styles.badgeImage} contentFit="cover" accessibilityLabel={business.name} />
        ) : (
          <View style={[styles.badgeImage, styles.badgeFallback]}>
            <AppText variant="headline" style={styles.badgeInitials}>
              {initials(business.name)}
            </AppText>
          </View>
        )}
        <View style={styles.cardBody}>
          <AppText variant="title" numberOfLines={2}>
            {business.name}
          </AppText>
          <AppText variant="caption" style={styles.meta} numberOfLines={1}>
            {[business.category_label, business.area].filter(Boolean).join(" · ")}
          </AppText>
          {business.is_verified ? (
            <AppText variant="caption" style={styles.verified}>
              Verified
            </AppText>
          ) : null}
        </View>
      </Card>
    </Pressable>
  );
}

function PersonChip({ person }: { person: HomePerson }) {
  const router = useRouter();
  const portrait = publicMediaUrl(person.portrait_key);
  const name = person.preferred_name || person.full_name;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push("/(tabs)/discover")}
      style={styles.personChip}
    >
      {portrait ? (
        <Image source={{ uri: portrait }} style={styles.personImage} contentFit="cover" accessibilityLabel={name} />
      ) : (
        <View style={[styles.personImage, styles.badgeFallback]}>
          <AppText variant="caption" style={styles.badgeInitials}>
            {initials(person.full_name)}
          </AppText>
        </View>
      )}
      <AppText variant="caption" style={styles.personName} numberOfLines={1}>
        {name}
      </AppText>
      {person.community ? (
        <AppText variant="caption" style={styles.personMeta} numberOfLines={1}>
          {person.community}
        </AppText>
      ) : null}
    </Pressable>
  );
}

function RadioCard({ onOpen }: { onOpen: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onOpen}>
      <View style={styles.radioCard}>
        <AppText variant="headline" style={styles.radioTitle}>
          EPE LAWA Radio
        </AppText>
        <AppText variant="body" style={styles.radioCopy}>
          The sound of Epe — Radio Lagos 107.5, Guts FM 104.9 and Eagle FM 102.5, live.
        </AppText>
        <View style={styles.radioButton}>
          <AppText variant="caption" style={styles.radioButtonText}>
            Open Radio
          </AppText>
        </View>
      </View>
    </Pressable>
  );
}

function MapAiCard() {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push("/map-ai")}
      accessibilityRole="button"
      accessibilityLabel="Open the Map AI assistant"
      style={({ pressed }) => [styles.mapCard, pressed && styles.pressable]}
    >
      <AppText variant="headline">Find your way with Map AI</AppText>
      <AppText variant="body" style={styles.mapCopy}>
        Ask for places, routes and fares around Epe Division in plain language.
      </AppText>
    </Pressable>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  const latest = useQuery({ queryKey: ["home", "latest"], queryFn: () => fetchHomeLatest(), staleTime: HOME_STALE_MS });
  const trending = useQuery({
    queryKey: ["home", "trending"],
    queryFn: () => fetchHomeTrending(),
    staleTime: HOME_STALE_MS,
  });
  const square = useQuery({ queryKey: ["home", "square"], queryFn: () => fetchSquarePreview(), staleTime: HOME_STALE_MS });
  const businesses = useQuery({
    queryKey: ["home", "businesses"],
    queryFn: () => fetchFeaturedBusinesses(),
    staleTime: HOME_STALE_MS,
  });
  const people = useQuery({ queryKey: ["home", "people"], queryFn: () => fetchHomePeople(), staleTime: HOME_STALE_MS });

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.refetchQueries({ queryKey: ["home", "latest"] }),
        queryClient.refetchQueries({ queryKey: ["home", "trending"] }),
        queryClient.refetchQueries({ queryKey: ["home", "square"] }),
        queryClient.refetchQueries({ queryKey: ["home", "businesses"] }),
        queryClient.refetchQueries({ queryKey: ["home", "people"] }),
      ]);
    } finally {
      setRefreshing(false);
    }
  }, [queryClient]);

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.forest}
            colors={[colors.forest]}
          />
        }
      >
        <View style={styles.masthead}>
          <AppText variant="display" style={styles.mastheadTitle}>
            EPE LAWA
          </AppText>
          <AppText variant="caption" style={styles.mastheadTagline}>
            The Voice of Epe Division
          </AppText>
        </View>

        <Section label="Latest stories" state={latest}>
          <View style={styles.grid}>
            {(latest.data ?? []).map((story) => (
              <StoryCard key={story.id} story={story} />
            ))}
          </View>
        </Section>

        <Section
          label="Trending now"
          state={trending}
          actionLabel="All news"
          onAction={() => router.push("/(tabs)/news")}
        >
          <View style={styles.stack}>
            {(trending.data ?? []).map((story, index) => (
              <TrendingRow key={story.id} story={story} rank={index + 1} />
            ))}
          </View>
        </Section>

        <Section
          label="Village Square"
          state={square}
          actionLabel="Open the Square"
          onAction={() => router.push("/(tabs)/square")}
        >
          <View style={styles.stack}>
            {(square.data ?? []).map((thread) => (
              <ThreadRow key={thread.id} thread={thread} />
            ))}
          </View>
        </Section>

        <Section label="Featured businesses" state={businesses}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
            {(businesses.data ?? []).map((business) => (
              <BusinessCard key={business.id} business={business} />
            ))}
          </ScrollView>
        </Section>

        <Section label="Who is who" state={people}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail}>
            {(people.data ?? []).map((person) => (
              <PersonChip key={person.id} person={person} />
            ))}
          </ScrollView>
        </Section>

        <RadioCard onOpen={() => router.push("/(tabs)/radio")} />
        <MapAiCard />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: spacing.xxl,
  },
  masthead: {
    backgroundColor: colors.forest,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    marginBottom: spacing.lg,
  },
  mastheadTitle: {
    color: colors.white,
  },
  mastheadTagline: {
    color: colors.sand,
    marginTop: spacing.xs,
  },
  section: {
    marginBottom: spacing.xl,
    paddingHorizontal: spacing.lg,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: spacing.md,
  },
  sectionAction: {
    color: colors.forest,
    fontWeight: "700",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.md,
  },
  halfCard: {
    flexGrow: 1,
    flexBasis: "46%",
  },
  cover: {
    width: "100%",
    aspectRatio: 16 / 9,
    backgroundColor: colors.sand,
  },
  cardBody: {
    padding: spacing.md,
    gap: spacing.xs,
  },
  category: {
    color: colors.forest,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  meta: {
    color: colors.charcoalMuted,
  },
  stack: {
    gap: spacing.md,
  },
  trendingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.white,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
    padding: spacing.md,
  },
  rankBadge: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    backgroundColor: colors.sand,
    alignItems: "center",
    justifyContent: "center",
  },
  rankText: {
    color: colors.forest,
    fontWeight: "700",
  },
  trendingCopy: {
    flex: 1,
    gap: 2,
  },
  threadRow: {
    backgroundColor: colors.white,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
    padding: spacing.md,
    gap: spacing.xs,
  },
  rail: {
    gap: spacing.md,
    paddingRight: spacing.lg,
  },
  railCard: {
    width: 220,
  },
  badgeImage: {
    width: "100%",
    aspectRatio: 2 / 1,
    backgroundColor: colors.sand,
  },
  badgeFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  badgeInitials: {
    color: colors.forest,
  },
  verified: {
    color: colors.success,
    fontWeight: "700",
  },
  personChip: {
    width: 84,
    alignItems: "center",
    gap: spacing.xs,
  },
  personImage: {
    width: 64,
    height: 64,
    borderRadius: radius.pill,
    backgroundColor: colors.sand,
  },
  personName: {
    color: colors.charcoal,
    textAlign: "center",
  },
  personMeta: {
    color: colors.charcoalMuted,
    textAlign: "center",
  },
  radioCard: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.lg,
    backgroundColor: colors.forest,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  radioTitle: {
    color: colors.white,
  },
  radioCopy: {
    color: colors.sand,
  },
  radioButton: {
    alignSelf: "flex-start",
    backgroundColor: colors.ivory,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    marginTop: spacing.xs,
  },
  radioButtonText: {
    color: colors.forest,
    fontWeight: "700",
  },
  mapCard: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.white,
    borderColor: colors.forest,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  mapCopy: {
    color: colors.charcoalMuted,
  },
  pressable: {
    opacity: 0.85,
  },
});
