import { useCallback, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Screen } from "../../../src/components/ui/screen";
import { AppText } from "../../../src/components/ui/text";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { colors, radius, spacing } from "../../../src/theme";
import { publicMediaUrl } from "../../../src/lib/media";
import {
  DISCOVER_PAGE_SIZE,
  fetchBusinessCategories,
  fetchPeopleDirectory,
  searchBusinesses,
  searchPeople,
} from "../../../src/features/discover/queries";
import type { BusinessListItem, PersonListItem } from "../../../src/features/discover/types";

const DISCOVER_STALE_MS = 5 * 60 * 1000;

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "")
    .join("")
    .toUpperCase();
}

function MapAiEntry() {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push("/map-ai")}
      accessibilityRole="button"
      accessibilityLabel="Open the Map AI assistant"
      style={({ pressed }) => [styles.mapAiEntry, pressed && styles.pressed]}
    >
      <AppText variant="title" style={styles.mapAiTitle}>
        Find your way with Map AI
      </AppText>
      <AppText variant="caption">Places, routes and fares in plain language</AppText>
    </Pressable>
  );
}

function BusinessRow({ business }: { business: BusinessListItem }) {
  const router = useRouter();
  const logo = publicMediaUrl(business.logo_key);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/business/${encodeURIComponent(business.slug)}`)}
      style={styles.row}
    >
      {logo ? (
        <Image source={{ uri: logo }} style={styles.logo} contentFit="cover" accessibilityLabel={business.name} />
      ) : (
        <View style={[styles.logo, styles.logoFallback]}>
          <AppText variant="title" style={styles.logoInitials}>
            {initials(business.name)}
          </AppText>
        </View>
      )}
      <View style={styles.rowBody}>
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
    </Pressable>
  );
}

function PersonRow({ person }: { person: PersonListItem }) {
  const router = useRouter();
  const portrait = publicMediaUrl(person.portrait_key);
  const name = person.preferred_name || person.full_name;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/person/${encodeURIComponent(person.slug)}`)}
      style={styles.row}
    >
      {portrait ? (
        <Image
          source={{ uri: portrait }}
          style={styles.portrait}
          contentFit="cover"
          accessibilityLabel={person.portrait_alt ?? name}
        />
      ) : (
        <View style={[styles.portrait, styles.logoFallback]}>
          <AppText variant="caption" style={styles.logoInitials}>
            {initials(person.full_name)}
          </AppText>
        </View>
      )}
      <View style={styles.rowBody}>
        <AppText variant="title" numberOfLines={2}>
          {name}
        </AppText>
        {person.community ? (
          <AppText variant="caption" style={styles.meta} numberOfLines={1}>
            {person.community}
          </AppText>
        ) : null}
      </View>
    </Pressable>
  );
}

type Tab = "businesses" | "people";

export default function DiscoverScreen() {
  const [tab, setTab] = useState<Tab>("businesses");
  const [term, setTerm] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [category, setCategory] = useState("");
  const [pages, setPages] = useState(1);

  const categories = useQuery({
    queryKey: ["discover", "categories"],
    queryFn: () => fetchBusinessCategories(),
    staleTime: DISCOVER_STALE_MS,
  });

  const resetPaging = useCallback(() => setPages(1), []);

  const list = useQuery<BusinessListItem[] | PersonListItem[]>({
    queryKey: ["discover", "list", tab, submitted, category, pages],
    queryFn: async () => {
      if (tab === "businesses") return searchBusinesses(submitted, category, pages - 1);
      // People: a search term narrows to matches; without one we page the A→Z directory
      if (submitted) return searchPeople(submitted);
      return fetchPeopleDirectory(pages - 1);
    },
    staleTime: DISCOVER_STALE_MS,
  });

  const items = list.data ?? [];
  const canLoadMore = items.length >= DISCOVER_PAGE_SIZE;

  const switchTab = (next: Tab) => {
    setTab(next);
    setCategory("");
    resetPaging();
  };

  return (
    <Screen>
      <View style={styles.header}>
        <AppText variant="headline">Discover</AppText>
        <MapAiEntry />
        <AppText variant="caption" style={styles.headerNote}>
          Businesses and people across Epe Division
        </AppText>
        <View style={styles.tabs}>
          {(["businesses", "people"] as Tab[]).map((value) => (
            <Pressable
              key={value}
              onPress={() => switchTab(value)}
              accessibilityRole="tab"
              style={[styles.tab, tab === value ? styles.tabActive : null]}
            >
              <AppText variant="caption" style={tab === value ? styles.tabTextActive : styles.tabText}>
                {value === "businesses" ? "Businesses" : "Who is who"}
              </AppText>
            </Pressable>
          ))}
        </View>
        <View style={styles.search}>
          <TextInput
            style={styles.searchInput}
            value={term}
            onChangeText={setTerm}
            onSubmitEditing={() => {
              setSubmitted(term.trim());
              resetPaging();
            }}
            returnKeyType="search"
            placeholder={tab === "businesses" ? "Search businesses…" : "Search people…"}
            placeholderTextColor={colors.charcoalMuted}
            accessibilityLabel={`Search ${tab}`}
          />
          {term || submitted || category ? (
            <Pressable
              onPress={() => {
                setTerm("");
                setSubmitted("");
                setCategory("");
                resetPaging();
              }}
              hitSlop={8}
              accessibilityRole="button"
            >
              <AppText variant="caption" style={styles.clear}>
                Clear
              </AppText>
            </Pressable>
          ) : null}
        </View>
        {tab === "businesses" && (categories.data ?? []).length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Pressable
              onPress={() => {
                setCategory("");
                resetPaging();
              }}
              style={[styles.chip, category === "" ? styles.chipActive : null]}
            >
              <AppText variant="caption" style={category === "" ? styles.chipTextActive : styles.chipText}>
                All
              </AppText>
            </Pressable>
            {(categories.data ?? []).map((item) => (
              <Pressable
                key={item.slug}
                onPress={() => {
                  setCategory(item.slug);
                  resetPaging();
                }}
                style={[styles.chip, category === item.slug ? styles.chipActive : null]}
              >
                <AppText variant="caption" style={category === item.slug ? styles.chipTextActive : styles.chipText}>
                  {item.label}
                </AppText>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>

      {list.isPending ? (
        <View style={styles.listPadding}>
          <SkeletonRow height={72} />
          <SkeletonRow height={72} />
          <SkeletonRow height={72} />
        </View>
      ) : list.isError ? (
        <View style={styles.listPadding}>
          <ErrorState title="Could not load this list" onRetry={() => list.refetch()} />
        </View>
      ) : items.length === 0 ? (
        <View style={styles.listPadding}>
          <EmptyState title="No matches yet" note="Try a different search or category." />
        </View>
      ) : (
        <FlatList<BusinessListItem | PersonListItem>
          data={items}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listPadding}
          renderItem={({ item }) =>
            "category_label" in item ? (
              <BusinessRow business={item} />
            ) : (
              <PersonRow person={item} />
            )
          }
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (canLoadMore && !list.isFetching) setPages((current) => current + 1);
          }}
        />
      )}

      <AppText variant="caption" style={styles.footerNote}>
        Who Is Who is an editorially managed directory — profiles are added by the EPE LAWA team, never
        self-published.
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    gap: spacing.md,
  },
  mapAiEntry: {
    backgroundColor: colors.forest,
    borderRadius: radius.card,
    padding: spacing.md,
    gap: 2,
  },
  mapAiTitle: {
    color: colors.ivory,
  },
  pressed: {
    opacity: 0.85,
  },
  headerNote: {
    color: colors.charcoalMuted,
  },
  tabs: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  tab: {
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  tabActive: {
    backgroundColor: colors.forest,
    borderColor: colors.forest,
  },
  tabText: {
    color: colors.charcoalMuted,
    fontWeight: "700",
  },
  tabTextActive: {
    color: colors.white,
    fontWeight: "700",
  },
  search: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.white,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    paddingVertical: spacing.md,
    fontSize: 15,
    color: colors.charcoal,
  },
  clear: {
    color: colors.forest,
    fontWeight: "700",
  },
  chips: {
    gap: spacing.sm,
    paddingBottom: spacing.xs,
  },
  chip: {
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.hairline,
    backgroundColor: colors.white,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
  },
  chipActive: {
    backgroundColor: colors.sand,
    borderColor: colors.forest,
  },
  chipText: {
    color: colors.charcoalMuted,
  },
  chipTextActive: {
    color: colors.forest,
    fontWeight: "700",
  },
  listPadding: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xxl,
    gap: spacing.md,
  },
  row: {
    flexDirection: "row",
    gap: spacing.md,
    alignItems: "center",
    backgroundColor: colors.white,
    borderColor: colors.hairline,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.card,
    padding: spacing.md,
  },
  logo: {
    width: 56,
    height: 56,
    borderRadius: radius.sm,
    backgroundColor: colors.sand,
  },
  portrait: {
    width: 56,
    height: 56,
    borderRadius: radius.pill,
    backgroundColor: colors.sand,
  },
  logoFallback: {
    alignItems: "center",
    justifyContent: "center",
  },
  logoInitials: {
    color: colors.forest,
  },
  rowBody: {
    flex: 1,
    gap: 2,
  },
  meta: {
    color: colors.charcoalMuted,
  },
  verified: {
    color: colors.success,
    fontWeight: "700",
  },
  footerNote: {
    color: colors.charcoalMuted,
    textAlign: "center",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
});
