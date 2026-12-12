/**
 * Stores — local businesses selling products with prices. Search by store,
 * product, area or category; filter by the most common categories; sort by
 * newest, name, number of products or lowest price. Each store is a card with
 * a big photo, its logo, area, product count and starting price, plus quick
 * WhatsApp and call buttons. Two or three cards across on a phone turned
 * sideways or a tablet. Only live stores (monthly fee paid and confirmed by an
 * admin) are listed. The list is cached, so it opens instantly and refreshes
 * in the background.
 */
import { useMemo, useState } from "react";
import { FlatList, Linking, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery } from "@tanstack/react-query";
import { colors, radius, shadow, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Button } from "../../src/components/ui/button";
import { Chip } from "../../src/components/ui/chip";
import { ScrollView } from "../../src/components/ui/scroll";
import { SearchBar } from "../../src/components/ui/search-bar";
import { showToast } from "../../src/components/ui/dialog";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, Skeleton } from "../../src/components/ui/state-views";
import { publicMediaUrl } from "../../src/lib/media";
import { useContentWidth } from "../../src/lib/content-frame";
import { smallImageUrl } from "../../src/features/data/images";
import { useDataSaverEnabled } from "../../src/features/data/saver";
import { useAuth } from "../../src/stores/auth";
import { haptic } from "../../src/lib/haptics";
import { telHref } from "../../src/features/discover/queries";
import { fetchStores, type StoreListItem, type StoreSort } from "../../src/features/stores/api";
import { nairaText, whatsappLink } from "../../src/features/stores/checkout";
import { arrangeStores, topCategories, type StoreListSort } from "../../src/features/stores/browse";

const SORTS: Array<{ key: StoreListSort; label: string }> = [
  { key: "recent", label: "Newest" },
  { key: "name", label: "A–Z" },
  { key: "products", label: "Most products" },
  { key: "cheapest", label: "Lowest price" },
];

export default function StoresScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const width = useContentWidth();
  const session = useAuth((s) => s.session);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<StoreListSort>("recent");
  const [category, setCategory] = useState<string | null>(null);
  // "Lowest price" is sorted on the phone from the newest-first list, so it shares that cache.
  const serverSort: StoreSort = sort === "cheapest" ? "recent" : sort;
  const list = useQuery({ queryKey: ["stores", "list", search, serverSort], queryFn: () => fetchStores(search, serverSort), staleTime: 60_000, gcTime: 24 * 3600_000 });
  const top = insets.top + DETAIL_BAR_HEIGHT + spacing.sm;
  const columns = width >= 900 ? 3 : width >= 600 ? 2 : 1;
  const cardWidth = Math.floor((width - spacing.lg * 2 - spacing.md * (columns - 1)) / columns);
  const all = list.data ?? [];
  const categories = useMemo(() => topCategories(all), [all]);
  const shown = useMemo(() => arrangeStores(all, { category, sort }), [all, category, sort]);
  const productCount = all.reduce((sum, store) => sum + store.products, 0);
  const reset = () => { setQuery(""); setSearch(""); setCategory(null); };

  const header = (
    <View style={styles.head}>
      <LinearGradient colors={[colors.navy, colors.royalSteel]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.intro}>
        <AppText variant="headline" tone="inverse">Shop Epe Division</AppText>
        <AppText variant="body" tone="inverseMuted">Order straight from local sellers on WhatsApp, by email or by phone, and pay them directly.</AppText>
        {all.length && !search ? <AppText variant="small" tone="inverse">{all.length} store{all.length === 1 ? "" : "s"} · {productCount} product{productCount === 1 ? "" : "s"}</AppText> : null}
      </LinearGradient>
      <SearchBar value={query} onChangeText={setQuery} onSubmit={() => setSearch(query)} placeholder="Search stores, products or areas" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {SORTS.map((item) => <Chip key={item.key} label={item.label} selected={sort === item.key} onPress={() => { haptic.tap(); setSort(item.key); }} />)}
      </ScrollView>
      {categories.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <Chip label="All" selected={!category} onPress={() => setCategory(null)} />
          {categories.map((name) => <Chip key={name} label={name} selected={category === name} onPress={() => { haptic.tap(); setCategory(category === name ? null : name); }} />)}
        </ScrollView>
      ) : null}
      {search || category ? (
        <Pressable onPress={reset} accessibilityRole="button" style={styles.clear}>
          <AppText variant="small" tone="accent">{shown.length} result{shown.length === 1 ? "" : "s"}{search ? ` for “${search}”` : ""}{category ? ` in ${category}` : ""} · Clear</AppText>
        </Pressable>
      ) : null}
    </View>
  );
  const footer = shown.length ? (
    <Pressable onPress={() => router.push("/my-store" as Href)} accessibilityRole="button" style={({ pressed }) => [styles.sell, pressed && styles.pressed]}>
      <Ionicons name="storefront-outline" size={24} color={colors.royalSteel} />
      <View style={styles.flex}>
        <AppText variant="subtitle">{session ? "Sell on EPE LAWA" : "Own a business in Epe Division?"}</AppText>
        <AppText variant="small" tone="muted">Open a store, list your products with photos and prices, and take orders on WhatsApp.</AppText>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.silver} />
    </Pressable>
  ) : undefined;

  return (
    <View style={styles.screen}>
      <DetailHeader title="Stores" right={<Button label={session ? "Your store" : "Sell here"} size="sm" variant="secondary" icon="storefront-outline" onPress={() => router.push("/my-store" as Href)} />} />
      {list.isPending ? (
        <View style={[styles.pad, { paddingTop: top }]}>{header}{[0, 1].map((i) => <Skeleton key={i} height={220} />)}</View>
      ) : list.isError && !list.data ? (
        <View style={[styles.pad, { paddingTop: top }]}>{header}<ErrorState error={list.error} onRetry={() => void list.refetch()} /></View>
      ) : (
        <FlatList
          key={columns}
          data={shown}
          numColumns={columns}
          keyExtractor={(item) => item.business_id}
          columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
          contentContainerStyle={[styles.pad, { paddingTop: top, paddingBottom: insets.bottom + spacing.xxl }]}
          ListHeaderComponent={header}
          ListFooterComponent={footer}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} progressViewOffset={top} />}
          ListEmptyComponent={
            <EmptyState
              icon="storefront-outline"
              title={search || category ? "No stores match that" : "No stores yet"}
              note={search || category ? "Try another word or category, or clear the search." : "Own a business listed on EPE LAWA? Open a store and list your products."}
              actionLabel={search || category ? "Clear search" : "Open your store"}
              onAction={() => (search || category ? reset() : router.push("/my-store" as Href))}
            />
          }
          renderItem={({ item }) => <StoreCard item={item} width={cardWidth} onPress={() => router.push(`/stores/${item.slug}` as Href)} />}
        />
      )}
    </View>
  );
}

function open(url: string | null) {
  if (!url) return;
  void Linking.openURL(url).catch(() => showToast("No app on this phone can open that link."));
}

function StoreCard({ item, width, onPress }: { item: StoreListItem; width: number; onPress: () => void }) {
  const saver = useDataSaverEnabled();
  const cover = smallImageUrl(publicMediaUrl(item.cover_key), 320, saver);
  const big = smallImageUrl(publicMediaUrl(item.cover_key), width > 480 ? 720 : 480, saver);
  const coverHeight = Math.round(Math.min(180, width * 0.48));
  const tel = telHref(item.phone);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${item.name}, ${item.products} products${item.from_kobo !== null ? `, from ${nairaText(item.from_kobo)}` : ""}`} style={({ pressed }) => [styles.card, { width }, pressed && styles.pressed]}>
      {cover ? <Image source={{ uri: big ?? cover }} placeholder={{ uri: cover }} style={[styles.cover, { height: coverHeight }]} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : (
        <LinearGradient colors={[colors.mist, colors.cloud]} style={[styles.cover, styles.coverEmpty, { height: coverHeight }]}>
          <Ionicons name="storefront-outline" size={32} color={colors.silver} />
        </LinearGradient>
      )}
      {item.from_kobo !== null ? (
        <View style={styles.pricePill}><AppText variant="label" tone="inverse">From {nairaText(item.from_kobo)}</AppText></View>
      ) : null}
      {/* Only the logo rides over the cover; the name sits fully below it on the card so it's never clipped. */}
      <View style={styles.logoRow}>
        <View style={styles.logo}><Avatar name={item.name} uri={publicMediaUrl(item.logo_key)} size={52} square /></View>
        <View style={styles.countPill}>
          <Ionicons name="pricetags-outline" size={13} color={colors.royalSteel} />
          <AppText variant="caption" tone="accent">{item.products} product{item.products === 1 ? "" : "s"}</AppText>
        </View>
      </View>
      <View style={styles.nameBlock}>
        <AppText variant="title" numberOfLines={2} style={styles.name}>{item.name}</AppText>
        {item.area ? (
          <View style={styles.metaRow}>
            <Ionicons name="location-outline" size={13} color={colors.inkMuted} />
            <AppText variant="small" tone="muted" numberOfLines={1} style={styles.flex}>{item.area}</AppText>
          </View>
        ) : null}
      </View>
      {item.about ? <AppText variant="small" tone="soft" numberOfLines={2} style={styles.about}>{item.about}</AppText> : null}
      {item.categories.length ? (
        <View style={styles.tags}>
          {item.categories.slice(0, 3).map((name) => <View key={name} style={styles.tag}><AppText variant="caption" numberOfLines={1}>{name}</AppText></View>)}
          {item.categories.length > 3 ? <AppText variant="caption">+{item.categories.length - 3}</AppText> : null}
        </View>
      ) : null}
      <View style={styles.actions}>
        {item.whatsapp ? <Button label="WhatsApp" size="sm" variant="secondary" icon="logo-whatsapp" onPress={() => open(whatsappLink(item.whatsapp, `Hello ${item.name}, I found your store on EPE LAWA.`))} /> : null}
        {tel ? <Button label="Call" size="sm" variant="secondary" icon="call-outline" onPress={() => open(tel)} /> : null}
        <View style={styles.flex} />
        <AppText variant="small" tone="accent">Visit store</AppText>
        <Ionicons name="chevron-forward" size={16} color={colors.royalSteel} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { paddingHorizontal: spacing.lg, gap: spacing.md },
  flex: { flex: 1, minWidth: 0 },
  head: { gap: spacing.md, marginBottom: spacing.sm },
  intro: { gap: spacing.xs, padding: spacing.lg, borderRadius: radius.card },
  chipRow: { flexDirection: "row", gap: spacing.sm, paddingRight: spacing.lg },
  clear: { alignSelf: "flex-start", minHeight: 32, justifyContent: "center" },
  gridRow: { gap: spacing.md },
  card: { borderRadius: radius.card, backgroundColor: colors.surface, overflow: "hidden", ...shadow.card },
  pressed: { opacity: 0.9 },
  cover: { width: "100%", backgroundColor: colors.mist },
  coverEmpty: { alignItems: "center", justifyContent: "center" },
  pricePill: { position: "absolute", top: spacing.sm, right: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: "rgba(10, 16, 35, 0.72)" },
  logoRow: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: spacing.md, paddingHorizontal: spacing.md },
  logo: { marginTop: -30, padding: 3, borderRadius: radius.md + 3, backgroundColor: colors.surface, ...shadow.card },
  countPill: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: spacing.sm, paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.pill, backgroundColor: colors.mist },
  nameBlock: { gap: 2, paddingHorizontal: spacing.md, marginTop: spacing.sm },
  name: { flexShrink: 1 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  about: { paddingHorizontal: spacing.md, marginTop: spacing.sm },
  tags: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.xs, paddingHorizontal: spacing.md, marginTop: spacing.sm },
  tag: { maxWidth: 140, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: colors.mist },
  actions: { flexDirection: "row", alignItems: "center", gap: spacing.sm, padding: spacing.md },
  sell: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, marginTop: spacing.sm, borderRadius: radius.lg, borderWidth: 1, borderStyle: "dashed", borderColor: colors.hairline, backgroundColor: colors.surface },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
