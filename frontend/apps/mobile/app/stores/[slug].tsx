/**
 * One store: a banner with the shop's logo, live badge and quick contacts, a
 * row of facts (products, price range, categories), then its products with
 * search, sort, category filters and an "In stock" switch, and a basket.
 * Checkout (two short steps: basket, then your details) sends the order
 * straight to the seller — "Checkout on WhatsApp" (prefilled message),
 * "Checkout by email" (prefilled email) or "Call to order". Shoppers pay the
 * seller directly; EPE LAWA never handles shoppers' money. The owner sees
 * "Manage store"; staff can hide a product that breaks the rules (checked
 * again in the database).
 */
import { useMemo, useState } from "react";
import { FlatList, Linking, Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { colors, radius, shadow, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Avatar } from "../../src/components/ui/avatar";
import { Badge } from "../../src/components/ui/badge";
import { Button } from "../../src/components/ui/button";
import { Chip } from "../../src/components/ui/chip";
import { Sheet } from "../../src/components/ui/sheet";
import { ScrollView } from "../../src/components/ui/scroll";
import { SearchBar } from "../../src/components/ui/search-bar";
import { TextField } from "../../src/components/ui/text-field";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { openShare } from "../../src/components/ui/share-sheet";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../../src/components/ui/detail-header";
import { EmptyState, ErrorState, Skeleton } from "../../src/components/ui/state-views";
import { publicMediaUrl } from "../../src/lib/media";
import { siteLink } from "../../src/lib/config";
import { haptic } from "../../src/lib/haptics";
import { errorMessage } from "../../src/lib/errors";
import { useContentWidth } from "../../src/lib/content-frame";
import { savedImageUrl, smallImageUrl } from "../../src/features/data/images";
import { useDataSaverEnabled } from "../../src/features/data/saver";
import { can, useAdminMode } from "../../src/features/admin/mode";
import { telHref } from "../../src/features/discover/queries";
import { fetchStore, staffHideProduct, type StorePage, type StoreProduct } from "../../src/features/stores/api";
import { basketCount, basketTotal, emailLink, nairaText, orderMessage, setQty, whatsappLink, type BasketLine } from "../../src/features/stores/checkout";
import { bannerKey, filterProducts, inStock, priceRange, PRODUCT_SORTS, sortProducts, stockNote, type ProductSort } from "../../src/features/stores/browse";

/** Stores with at least this many products get a search box. */
const SEARCH_FROM = 6;
const ABOUT_PREVIEW = 180;

export default function StoreScreen() {
  const { slug: raw } = useLocalSearchParams<{ slug: string }>();
  const slug = String(raw ?? "").slice(0, 120);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const client = useQueryClient();
  const width = useContentWidth();
  const saver = useDataSaverEnabled();
  const capabilities = useAdminMode((s) => s.capabilities);
  const staff = can(capabilities, "business.review") || can(capabilities, "order.manage");
  const store = useQuery({ queryKey: ["stores", "page", slug], queryFn: () => fetchStore(slug), enabled: Boolean(slug), staleTime: 60_000, gcTime: 24 * 3600_000 });
  const [category, setCategory] = useState<string | null>(null);
  const [sort, setSort] = useState<ProductSort>("featured");
  const [search, setSearch] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [openProduct, setOpenProduct] = useState<StoreProduct | null>(null);
  const [checkout, setCheckout] = useState(false);
  const top = insets.top + DETAIL_BAR_HEIGHT + spacing.sm;
  // Two across on a phone held upright, three sideways or on a small tablet, four on a big screen.
  const columns = width >= 900 ? 4 : width >= 600 ? 3 : 2;
  const cardWidth = Math.floor((width - spacing.lg * 2 - spacing.md * (columns - 1)) / columns);

  const data = store.data ?? null;
  const products = data?.products ?? [];
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const product of products) if (product.category) set.add(product.category);
    for (const name of data?.categories ?? []) set.add(name);
    return [...set].slice(0, 30);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => sortProducts(filterProducts(products, { category, search, inStockOnly }), sort), [products, category, search, inStockOnly, sort]);
  const range = useMemo(() => priceRange(products), [products]);
  const qtyOf = (id: string) => basket.find((line) => line.id === id)?.qty ?? 0;
  const change = (product: StoreProduct, qty: number) => {
    haptic.tap();
    setBasket((lines) => setQty(lines, { id: product.id, name: product.name, price_kobo: product.price_kobo }, qty));
  };
  const filtered = Boolean(category || search.trim() || inStockOnly);
  const clearFilters = () => { setCategory(null); setSearch(""); setInStockOnly(false); };

  const toggleHidden = async (product: StoreProduct) => {
    const hide = !product.hidden;
    if (hide && !(await confirmDialog({ title: "Hide this product?", message: "Shoppers won't see it. The owner still can.", confirmLabel: "Hide", destructive: true }))) return;
    try {
      await staffHideProduct(product.id, hide);
      showToast(hide ? "Product hidden" : "Product shown again");
      await client.invalidateQueries({ queryKey: ["stores"] });
    } catch (error) {
      showToast(errorMessage(error));
    }
  };

  if (store.isPending) {
    return (
      <View style={styles.screen}>
        <DetailHeader title="Store" />
        <View style={[styles.pad, { paddingTop: top }]}>
          <Skeleton height={160} />
          <Skeleton height={72} />
          <View style={styles.gridRow}>{[0, 1].map((i) => <View key={i} style={styles.flex}><Skeleton height={200} /></View>)}</View>
        </View>
      </View>
    );
  }
  if (!data) {
    return (
      <View style={styles.screen}>
        <DetailHeader title="Store" />
        <View style={[styles.pad, { paddingTop: top }]}>
          {store.isError ? <ErrorState error={store.error} onRetry={() => void store.refetch()} /> : (
            <EmptyState icon="storefront-outline" title="This store is not open" note="It may be closed for now. Find other stores in the directory." actionLabel="All stores" onAction={() => router.replace("/stores" as Href)} />
          )}
        </View>
      </View>
    );
  }

  const share = () => openShare({ title: data.name, url: siteLink(`/stores/${data.slug}`), text: "Shop on EPE LAWA", imageUrl: publicMediaUrl(data.logo_key) });
  const banner = savedImageUrl(publicMediaUrl(bannerKey(products)), 720, saver);
  const bannerHeight = Math.round(Math.min(220, Math.max(140, width * 0.36)));
  const long = (data.about?.length ?? 0) > ABOUT_PREVIEW;
  const header = (
    <View style={styles.head}>
      <View style={styles.hero}>
        {banner ? <Image source={{ uri: banner }} style={[styles.banner, { height: bannerHeight }]} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : (
          <LinearGradient colors={[colors.navy, colors.royalSteel]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.banner, { height: bannerHeight }]} />
        )}
        {/* Only the logo overlaps the banner; the name and details sit below it on the card. */}
        <View style={styles.heroCard}>
          <View style={styles.logoLine}>
            <View style={styles.logoRing}><Avatar name={data.name} uri={publicMediaUrl(data.logo_key)} size={72} square /></View>
            <Badge label={data.live ? "Open" : "Not live"} tone={data.live ? "success" : "warning"} icon={data.live ? "storefront" : "time-outline"} />
          </View>
          <AppText variant="headline" numberOfLines={3} style={styles.heroName} accessibilityRole="header">{data.name}</AppText>
          {data.area ? (
            <View style={styles.metaRow}>
              <Ionicons name="location-outline" size={14} color={colors.inkMuted} />
              <AppText variant="small" tone="muted" numberOfLines={1} style={styles.flex}>{data.area}</AppText>
            </View>
          ) : null}
          {data.address ? <AppText variant="caption" numberOfLines={2}>{data.address}</AppText> : null}
        </View>
      </View>

      <View style={styles.stats}>
        <Stat icon="pricetags-outline" value={String(products.length)} label={products.length === 1 ? "product" : "products"} />
        <Stat icon="cash-outline" value={range ? (range.low === range.high ? nairaText(range.low) : `${nairaText(range.low)}+`) : "—"} label={range && range.low !== range.high ? `up to ${nairaText(range.high)}` : "price"} />
        <Stat icon="grid-outline" value={String(categories.length)} label={categories.length === 1 ? "category" : "categories"} />
      </View>

      {/* Wraps instead of scrolling sideways so no button hides half off-screen. Share lives in the top bar. */}
      <View style={styles.contact}>
        {data.whatsapp ? <Button label="WhatsApp" icon="logo-whatsapp" size="sm" onPress={() => open(whatsappLink(data.whatsapp, `Hello ${data.name}, I found your store on EPE LAWA.`))} /> : null}
        {telHref(data.phone) ? <Button label="Call" icon="call-outline" variant="secondary" size="sm" onPress={() => open(telHref(data.phone))} /> : null}
        {data.email ? <Button label="Email" icon="mail-outline" variant="secondary" size="sm" onPress={() => open(emailLink(data.email, `Hello from EPE LAWA — ${data.name}`, `Hello ${data.name},\n\n`))} /> : null}
        <Button label="Business profile" icon="business-outline" variant="secondary" size="sm" onPress={() => router.push(`/business/${data.slug}` as Href)} />
      </View>

      {data.mine ? (
        <View style={styles.ownerBar}>
          <Ionicons name="person-circle-outline" size={22} color={colors.royalSteel} />
          <View style={styles.flex}>
            <AppText variant="subtitle">This is your store</AppText>
            <AppText variant="small" tone="muted">{data.live ? "Shoppers can see it now." : "Shoppers can't see it yet. Pay the monthly fee to open it."}</AppText>
          </View>
          <Button label="Manage" size="sm" icon="create-outline" onPress={() => router.push("/my-store" as Href)} />
        </View>
      ) : null}

      {data.about ? (
        <Pressable onPress={() => long && setAboutOpen(!aboutOpen)} disabled={!long} accessibilityRole={long ? "button" : undefined} accessibilityHint={long ? (aboutOpen ? "Shows less" : "Shows the full description") : undefined} style={styles.about}>
          <AppText variant="label" tone="muted">ABOUT</AppText>
          <AppText variant="body" tone="soft">{long && !aboutOpen ? `${data.about.slice(0, ABOUT_PREVIEW).trimEnd()}…` : data.about}</AppText>
          {long ? <AppText variant="small" tone="accent">{aboutOpen ? "Show less" : "Read more"}</AppText> : null}
        </Pressable>
      ) : null}

      {products.length >= SEARCH_FROM ? <SearchBar value={search} onChangeText={setSearch} placeholder={`Search ${data.name}`} /> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
        {PRODUCT_SORTS.map((item) => <Chip key={item.key} label={item.label} selected={sort === item.key} onPress={() => { haptic.tap(); setSort(item.key); }} />)}
        <Chip label="In stock" selected={inStockOnly} onPress={() => { haptic.tap(); setInStockOnly(!inStockOnly); }} />
      </ScrollView>
      {categories.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <Chip label="All" selected={!category} onPress={() => setCategory(null)} />
          {categories.map((name) => <Chip key={name} label={name} selected={category === name} onPress={() => setCategory(category === name ? null : name)} />)}
        </ScrollView>
      ) : null}
      {filtered ? (
        <Pressable onPress={clearFilters} accessibilityRole="button" style={styles.clear}>
          <AppText variant="small" tone="accent">{shown.length} of {products.length} products · Clear filters</AppText>
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <DetailHeader title={data.name} right={<Button label="Share" size="sm" variant="ghost" icon="share-outline" onPress={share} />} />
      <FlatList
        key={columns}
        data={shown}
        numColumns={columns}
        keyExtractor={(item) => item.id}
        columnWrapperStyle={styles.gridRow}
        contentContainerStyle={[styles.pad, { paddingTop: top, paddingBottom: insets.bottom + (basket.length ? 120 : spacing.xxl) }]}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          filtered ? (
            <EmptyState icon="search-outline" title="Nothing matches" note="Try another word or category." actionLabel="Clear filters" onAction={clearFilters} />
          ) : (
            <EmptyState icon="pricetags-outline" title="No products yet" note={data.mine ? "Add products in Manage store." : "Check back soon."} />
          )
        }
        onRefresh={() => void store.refetch()}
        refreshing={store.isRefetching}
        renderItem={({ item }) => (
          <ProductCard
            product={item}
            width={cardWidth}
            qty={qtyOf(item.id)}
            staff={staff && !data.mine}
            onOpen={() => setOpenProduct(item)}
            onQty={(qty) => change(item, qty)}
            onToggleHidden={() => void toggleHidden(item)}
          />
        )}
      />

      {basket.length ? (
        <View style={[styles.basketBar, { bottom: insets.bottom + spacing.md }]}>
          <Pressable onPress={() => setCheckout(true)} accessibilityRole="button" accessibilityLabel={`Basket: ${basketCount(basket)} items, ${nairaText(basketTotal(basket))}. Check out`} style={({ pressed }) => [styles.basketInner, pressed && styles.pressed]}>
            <Ionicons name="bag-handle" size={20} color={colors.white} />
            <AppText variant="subtitle" tone="inverse" style={styles.flex}>{basketCount(basket)} item{basketCount(basket) === 1 ? "" : "s"} · {nairaText(basketTotal(basket))}</AppText>
            <AppText variant="subtitle" tone="inverse">Check out</AppText>
            <Ionicons name="chevron-forward" size={18} color={colors.white} />
          </Pressable>
        </View>
      ) : null}

      <ProductSheet product={openProduct} qty={openProduct ? qtyOf(openProduct.id) : 0} onClose={() => setOpenProduct(null)} onQty={(qty) => openProduct && change(openProduct, qty)} />
      <CheckoutSheet visible={checkout} store={data} basket={basket} onQty={(line, qty) => setBasket((lines) => setQty(lines, line, qty))} onClose={() => setCheckout(false)} onSent={() => { setCheckout(false); setBasket([]); }} />
    </View>
  );
}

function open(url: string | null) {
  if (!url) return;
  void Linking.openURL(url).catch(() => showToast("No app on this phone can open that link."));
}

function Stat({ icon, value, label }: { icon: keyof typeof Ionicons.glyphMap; value: string; label: string }) {
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${value} ${label}`}>
      <Ionicons name={icon} size={16} color={colors.royalSteel} />
      <AppText variant="subtitle" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{value}</AppText>
      <AppText variant="caption" numberOfLines={1}>{label}</AppText>
    </View>
  );
}

function ProductCard({ product, width, qty, staff, onOpen, onQty, onToggleHidden }: { product: StoreProduct; width: number; qty: number; staff: boolean; onOpen: () => void; onQty: (qty: number) => void; onToggleHidden: () => void }) {
  const saver = useDataSaverEnabled();
  const photo = smallImageUrl(publicMediaUrl(product.photo_key), width > 300 ? 720 : 480, saver);
  const orderable = inStock(product);
  const note = product.hidden ? null : stockNote(product);
  return (
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${product.name}, ${nairaText(product.price_kobo)}${orderable ? "" : ", out of stock"}`} style={({ pressed }) => [styles.card, { width }, pressed && styles.pressed]}>
      <View>
        {photo ? <Image source={{ uri: photo }} style={[styles.photo, { height: width }, !orderable && styles.faded]} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : (
          <View style={[styles.photo, styles.photoEmpty, { height: width }]}><Ionicons name="image-outline" size={28} color={colors.silver} /></View>
        )}
        {product.hidden ? <View style={styles.overlayBadge}><Badge label="Hidden by staff" tone="danger" /></View> : note ? <View style={styles.overlayBadge}><Badge label={note} tone={orderable ? "info" : "warning"} /></View> : null}
      </View>
      <View style={styles.cardBody}>
        <AppText variant="small" numberOfLines={2} style={styles.bold}>{product.name}</AppText>
        <AppText variant="subtitle" tone="accent">{nairaText(product.price_kobo)}</AppText>
        {product.category ? <AppText variant="caption" numberOfLines={1}>{product.category}</AppText> : null}
        {orderable ? (
          qty ? <Stepper qty={qty} onQty={onQty} compact /> : <Button label="Add" size="sm" variant="secondary" icon="add" onPress={() => onQty(1)} />
        ) : null}
        {staff ? <Button label={product.hidden ? "Show" : "Hide"} size="sm" variant="ghost" icon={product.hidden ? "eye-outline" : "eye-off-outline"} onPress={onToggleHidden} /> : null}
      </View>
    </Pressable>
  );
}

function Stepper({ qty, onQty, disabled, compact }: { qty: number; onQty: (qty: number) => void; disabled?: boolean; compact?: boolean }) {
  return (
    <View style={[styles.stepper, compact && styles.stepperCompact]}>
      <Pressable onPress={() => onQty(qty - 1)} disabled={disabled || qty <= 0} accessibilityRole="button" accessibilityLabel="One less" style={styles.stepBtn}><Ionicons name={qty === 1 && compact ? "trash-outline" : "remove"} size={18} color={colors.heading} /></Pressable>
      <AppText variant="subtitle" style={styles.qty} accessibilityLabel={`${qty} in basket`}>{qty}</AppText>
      <Pressable onPress={() => onQty(qty + 1)} disabled={disabled || qty >= 99} accessibilityRole="button" accessibilityLabel="One more" style={styles.stepBtn}><Ionicons name="add" size={18} color={colors.heading} /></Pressable>
    </View>
  );
}

function ProductSheet({ product, qty, onClose, onQty }: { product: StoreProduct | null; qty: number; onClose: () => void; onQty: (qty: number) => void }) {
  const saver = useDataSaverEnabled();
  const width = useContentWidth();
  const photo = product ? savedImageUrl(publicMediaUrl(product.photo_key), 720, saver) : null;
  const orderable = product ? inStock(product) : false;
  const note = product ? stockNote(product) : null;
  return (
    <Sheet
      visible={Boolean(product)}
      onClose={onClose}
      title={product?.name ?? ""}
      subtitle={product ? nairaText(product.price_kobo) : undefined}
      scroll
      footer={product ? (orderable ? (
        <View style={styles.sheetRow}>
          <Stepper qty={qty} onQty={onQty} />
          <Button label={qty ? `Done · ${nairaText(product.price_kobo * qty)}` : "Add to basket"} icon={qty ? "checkmark" : "bag-add-outline"} onPress={() => { if (!qty) onQty(1); onClose(); }} style={styles.flex} />
        </View>
      ) : <Badge label="Out of stock" tone="warning" />) : null}
    >
      {product ? (
        <View style={styles.sheetBody}>
          {photo ? <Image source={{ uri: photo }} style={[styles.bigPhoto, { height: Math.min(360, width - spacing.lg * 2) }]} contentFit="cover" accessibilityIgnoresInvertColors /> : null}
          <View style={styles.metaRow}>
            {product.category ? <Badge label={product.category} tone="info" /> : null}
            {note && orderable ? <Badge label={note} tone="info" /> : null}
            {product.stock !== null && orderable && !note ? <AppText variant="small" tone="muted">{product.stock} in stock</AppText> : null}
          </View>
          {product.description ? <AppText variant="body" tone="soft">{product.description}</AppText> : null}
        </View>
      ) : null}
    </Sheet>
  );
}

function CheckoutSheet({ visible, store, basket, onQty, onClose, onSent }: { visible: boolean; store: StorePage; basket: BasketLine[]; onQty: (line: BasketLine, qty: number) => void; onClose: () => void; onSent: () => void }) {
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  // Two short steps (T143): check the basket, then your details and how to send it. The buttons stay pinned.
  const [step, setStep] = useState<"basket" | "send">("basket");
  const message = orderMessage(store.name, basket, note, name);
  const wa = whatsappLink(store.whatsapp, message);
  const mail = emailLink(store.email, `Order from EPE LAWA — ${store.name}`, message);
  const tel = telHref(store.phone);
  const close = () => { setStep("basket"); onClose(); };
  const send = async (url: string | null) => {
    if (!url) return;
    try {
      await Linking.openURL(url);
      haptic.success();
      if (await confirmDialog({ title: "Did your order go through?", message: "The seller replies with payment and delivery details. Clear your basket?", confirmLabel: "Clear basket", cancelLabel: "Keep it" })) { setStep("basket"); onSent(); }
    } catch {
      showToast("No app on this phone can open that link.");
    }
  };
  const total = nairaText(basketTotal(basket));
  const empty = !basket.length;
  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={step === "basket" ? "Your basket" : "Send your order"}
      subtitle={`${store.name} · ${total} · Step ${step === "basket" ? 1 : 2} of 2`}
      scroll
      footer={step === "basket" ? (
        <Button label={empty ? "Your basket is empty" : `Next · ${total}`} icon="arrow-forward" onPress={() => { haptic.tap(); setStep("send"); }} disabled={empty} fullWidth />
      ) : (
        <>
          {wa ? <Button label="Checkout on WhatsApp" icon="logo-whatsapp" onPress={() => void send(wa)} fullWidth /> : null}
          <View style={styles.sheetRow}>
            <Button label="Back" icon="arrow-back" variant="secondary" onPress={() => setStep("basket")} style={styles.flex} />
            {mail ? <Button label="Email" icon="mail-outline" variant="secondary" onPress={() => void send(mail)} accessibilityLabel="Checkout by email" style={styles.flex} /> : null}
            {tel ? <Button label="Call" icon="call-outline" variant="secondary" onPress={() => open(tel)} accessibilityLabel="Call to order" style={styles.flex} /> : null}
          </View>
        </>
      )}
    >
      {step === "basket" ? (
        <View style={styles.sheetBody}>
          {basket.map((line) => (
            <View key={line.id} style={styles.line}>
              <View style={styles.flex}>
                <AppText variant="body" numberOfLines={2}>{line.name}</AppText>
                <AppText variant="small" tone="muted">{nairaText(line.price_kobo)} each · {nairaText(line.price_kobo * line.qty)}</AppText>
              </View>
              <Stepper qty={line.qty} onQty={(qty) => onQty(line, qty)} />
            </View>
          ))}
          {empty ? <AppText variant="body" tone="muted">Add products from the store to order them.</AppText> : (
            <View style={styles.totalRow}>
              <AppText variant="subtitle" style={styles.flex}>Total</AppText>
              <AppText variant="title">{total}</AppText>
            </View>
          )}
        </View>
      ) : (
        <View style={styles.sheetBody}>
          <TextField label="Your name (optional)" value={name} onChangeText={setName} maxLength={80} autoComplete="name" />
          <TextField label="Note for the seller (optional)" value={note} onChangeText={setNote} maxLength={500} multiline placeholder="Delivery area, colour, size, when you need it…" />
          <AppText variant="small" tone="muted">You pay the seller directly. EPE LAWA doesn't take payment for orders, so agree on payment and delivery with the seller.</AppText>
          {!wa && !mail && !tel ? <AppText variant="small" tone="danger">This seller has no WhatsApp, email or phone on their listing yet.</AppText> : null}
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { paddingHorizontal: spacing.lg, gap: spacing.md },
  flex: { flex: 1, minWidth: 0 },
  head: { gap: spacing.md, marginBottom: spacing.sm },
  hero: { borderRadius: radius.card, backgroundColor: colors.surface, overflow: "hidden", ...shadow.card },
  banner: { width: "100%", backgroundColor: colors.mist },
  heroCard: { gap: spacing.xs, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  logoLine: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: spacing.md, marginBottom: spacing.sm },
  logoRing: { marginTop: -40, padding: 3, borderRadius: radius.md + 3, backgroundColor: colors.surface, ...shadow.card },
  heroName: { flexShrink: 1 },
  metaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm, marginTop: 2 },
  stats: { flexDirection: "row", gap: spacing.sm },
  stat: { flex: 1, minWidth: 0, gap: 2, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, ...shadow.card },
  contact: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  ownerBar: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.mist },
  about: { gap: spacing.xs, padding: spacing.lg, borderRadius: radius.lg, backgroundColor: colors.surface, ...shadow.card },
  chipRow: { flexDirection: "row", gap: spacing.sm, paddingRight: spacing.lg },
  clear: { alignSelf: "flex-start", minHeight: 32, justifyContent: "center" },
  gridRow: { gap: spacing.md },
  card: { borderRadius: radius.lg, backgroundColor: colors.surface, overflow: "hidden", ...shadow.card },
  pressed: { opacity: 0.9 },
  photo: { width: "100%", backgroundColor: colors.mist },
  faded: { opacity: 0.55 },
  photoEmpty: { alignItems: "center", justifyContent: "center" },
  overlayBadge: { position: "absolute", top: spacing.sm, left: spacing.sm },
  cardBody: { padding: spacing.sm, gap: spacing.xs },
  bold: { fontWeight: "700" },
  basketBar: { position: "absolute", left: spacing.lg, right: spacing.lg },
  basketInner: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 56, paddingHorizontal: spacing.lg, borderRadius: 28, backgroundColor: colors.navy, ...shadow.raised },
  sheetBody: { gap: spacing.md },
  bigPhoto: { width: "100%", borderRadius: radius.lg, backgroundColor: colors.mist },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  stepper: { flexDirection: "row", alignItems: "center", gap: spacing.xs, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, paddingHorizontal: spacing.xs },
  stepperCompact: { alignSelf: "stretch", justifyContent: "space-between" },
  stepBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  qty: { minWidth: 24, textAlign: "center" },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  totalRow: { flexDirection: "row", alignItems: "center", paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.hairline },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
