/**
 * Stores — local businesses selling products with prices. Search by store,
 * product, area or category; sort by newest, name or number of products.
 * Only live stores (monthly fee paid and confirmed by an admin) are listed.
 * The list is cached, so it opens instantly and refreshes in the background.
 */
import { useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { colors, radius, shadow, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Button } from "../../src/components/ui/button";
import { Chip } from "../../src/components/ui/chip";
import { SearchBar } from "../../src/components/ui/search-bar";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, Skeleton } from "../../src/components/ui/state-views";
import { publicMediaUrl } from "../../src/lib/media";
import { smallImageUrl } from "../../src/features/data/images";
import { useDataSaverEnabled } from "../../src/features/data/saver";
import { useAuth } from "../../src/stores/auth";
import { haptic } from "../../src/lib/haptics";
import { fetchStores, type StoreListItem, type StoreSort } from "../../src/features/stores/api";
import { nairaText } from "../../src/features/stores/checkout";

const SORTS: Array<{ key: StoreSort; label: string }> = [
  { key: "recent", label: "Newest" },
  { key: "name", label: "A–Z" },
  { key: "products", label: "Most products" },
];

export default function StoresScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const session = useAuth((s) => s.session);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<StoreSort>("recent");
  const list = useQuery({ queryKey: ["stores", "list", search, sort], queryFn: () => fetchStores(search, sort), staleTime: 60_000, gcTime: 24 * 3600_000 });
  const top = insets.top + DETAIL_BAR_HEIGHT + spacing.sm;

  const header = (
    <View style={styles.head}>
      <AppText variant="body" tone="soft">Shop from businesses across Epe Division. Order straight from the seller on WhatsApp, by email or by phone.</AppText>
      <SearchBar value={query} onChangeText={setQuery} onSubmit={() => setSearch(query)} placeholder="Search stores, products or areas" />
      <View style={styles.chips}>
        {SORTS.map((item) => <Chip key={item.key} label={item.label} selected={sort === item.key} onPress={() => { haptic.tap(); setSort(item.key); }} />)}
      </View>
      {search ? (
        <Pressable onPress={() => { setQuery(""); setSearch(""); }} accessibilityRole="button" style={styles.clear}>
          <AppText variant="small" tone="accent">Results for “{search}” · Clear</AppText>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <DetailHeader title="Stores" right={<Button label={session ? "Your store" : "Sell here"} size="sm" variant="secondary" icon="storefront-outline" onPress={() => router.push("/my-store" as Href)} />} />
      {list.isPending ? (
        <View style={[styles.pad, { paddingTop: top }]}>{header}{[0, 1, 2].map((i) => <Skeleton key={i} height={96} />)}</View>
      ) : list.isError && !list.data ? (
        <View style={[styles.pad, { paddingTop: top }]}>{header}<ErrorState error={list.error} onRetry={() => void list.refetch()} /></View>
      ) : (
        <FlatList
          data={list.data ?? []}
          keyExtractor={(item) => item.business_id}
          contentContainerStyle={[styles.pad, { paddingTop: top, paddingBottom: insets.bottom + spacing.xxl }]}
          ListHeaderComponent={header}
          refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} progressViewOffset={top} />}
          ListEmptyComponent={
            <EmptyState
              icon="storefront-outline"
              title={search ? "No stores match that" : "No stores yet"}
              note={search ? "Try another word, or clear the search." : "Own a business listed on EPE LAWA? Open a store and list your products."}
              actionLabel={search ? "Clear search" : "Open your store"}
              onAction={() => (search ? (setQuery(""), setSearch("")) : router.push("/my-store" as Href))}
            />
          }
          renderItem={({ item }) => <StoreRow item={item} onPress={() => router.push(`/stores/${item.slug}` as Href)} />}
        />
      )}
    </View>
  );
}

function StoreRow({ item, onPress }: { item: StoreListItem; onPress: () => void }) {
  const saver = useDataSaverEnabled();
  const cover = smallImageUrl(publicMediaUrl(item.cover_key), 320, saver);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${item.name}, ${item.products} products`} style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {cover ? <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : (
        <View style={[styles.cover, styles.coverEmpty]}><Avatar name={item.name} uri={publicMediaUrl(item.logo_key)} size={52} square /></View>
      )}
      <View style={styles.rowText}>
        <AppText variant="title" numberOfLines={1}>{item.name}</AppText>
        <AppText variant="small" tone="muted" numberOfLines={1}>{[item.area, `${item.products} product${item.products === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</AppText>
        {item.from_kobo !== null ? <AppText variant="small" tone="accent">From {nairaText(item.from_kobo)}</AppText> : null}
        {item.categories.length ? <AppText variant="caption" numberOfLines={1}>{item.categories.slice(0, 4).join(" · ")}</AppText> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.silver} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { paddingHorizontal: spacing.lg, gap: spacing.md },
  head: { gap: spacing.md, marginBottom: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  clear: { alignSelf: "flex-start", minHeight: 32, justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, ...shadow.card },
  pressed: { opacity: 0.9 },
  cover: { width: 76, height: 76, borderRadius: radius.md, backgroundColor: colors.mist },
  coverEmpty: { alignItems: "center", justifyContent: "center" },
  rowText: { flex: 1, gap: 2, minWidth: 0 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
