/**
 * One store: the business, its products with photos and prices, category
 * filters and a basket. Checkout sends the order straight to the seller —
 * "Checkout on WhatsApp" (prefilled message), "Checkout by email" (prefilled
 * email) or "Call to order". Shoppers pay the seller directly; EPE LAWA never
 * handles shoppers' money. The owner sees "Manage store"; staff can hide a
 * product that breaks the rules (checked again in the database).
 */
import { useMemo, useState } from "react";
import { FlatList, Linking, Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { Image } from "expo-image";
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

export default function StoreScreen() {
  const { slug: raw } = useLocalSearchParams<{ slug: string }>();
  const slug = String(raw ?? "").slice(0, 120);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const client = useQueryClient();
  const width = useContentWidth();
  const capabilities = useAdminMode((s) => s.capabilities);
  const staff = can(capabilities, "business.review") || can(capabilities, "order.manage");
  const store = useQuery({ queryKey: ["stores", "page", slug], queryFn: () => fetchStore(slug), enabled: Boolean(slug), staleTime: 60_000, gcTime: 24 * 3600_000 });
  const [category, setCategory] = useState<string | null>(null);
  const [basket, setBasket] = useState<BasketLine[]>([]);
  const [openProduct, setOpenProduct] = useState<StoreProduct | null>(null);
  const [checkout, setCheckout] = useState(false);
  const top = insets.top + DETAIL_BAR_HEIGHT + spacing.sm;
  const columns = width >= 600 ? 3 : 2;
  const cardWidth = Math.floor((width - spacing.lg * 2 - spacing.md * (columns - 1)) / columns);

  const data = store.data ?? null;
  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const product of data?.products ?? []) if (product.category) set.add(product.category);
    for (const name of data?.categories ?? []) set.add(name);
    return [...set].slice(0, 30);
  }, [data]);
  const shown = (data?.products ?? []).filter((product) => !category || product.category === category);
  const qtyOf = (id: string) => basket.find((line) => line.id === id)?.qty ?? 0;
  const change = (product: StoreProduct, qty: number) => {
    haptic.tap();
    setBasket((lines) => setQty(lines, { id: product.id, name: product.name, price_kobo: product.price_kobo }, qty));
  };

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
        <View style={[styles.pad, { paddingTop: top }]}>{[0, 1, 2].map((i) => <Skeleton key={i} height={120} />)}</View>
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
  const header = (
    <View style={styles.head}>
      <View style={styles.identity}>
        <Avatar name={data.name} uri={publicMediaUrl(data.logo_key)} size={64} square />
        <View style={styles.flex}>
          <AppText variant="headline" numberOfLines={2}>{data.name}</AppText>
          {data.area ? <AppText variant="small" tone="muted">{data.area}</AppText> : null}
        </View>
      </View>
      {data.mine ? (
        <View style={styles.ownerBar}>
          <View style={styles.flex}>
            <AppText variant="subtitle">This is your store</AppText>
            <AppText variant="small" tone="muted">{data.live ? "Shoppers can see it now." : "Shoppers can't see it yet. Pay the monthly fee to open it."}</AppText>
          </View>
          <Button label="Manage" size="sm" icon="create-outline" onPress={() => router.push("/my-store" as Href)} />
        </View>
      ) : null}
      {data.about ? <AppText variant="body" tone="soft">{data.about}</AppText> : null}
      <View style={styles.contact}>
        {data.whatsapp ? <Button label="WhatsApp" icon="logo-whatsapp" variant="secondary" size="sm" onPress={() => open(whatsappLink(data.whatsapp, `Hello ${data.name}, I found your store on EPE LAWA.`))} /> : null}
        {telHref(data.phone) ? <Button label="Call" icon="call-outline" variant="secondary" size="sm" onPress={() => open(telHref(data.phone))} /> : null}
        <Button label="Business profile" icon="business-outline" variant="ghost" size="sm" onPress={() => router.push(`/business/${data.slug}` as Href)} />
      </View>
      {categories.length ? (
        <View style={styles.chips}>
          <Chip label="All" selected={!category} onPress={() => setCategory(null)} />
          {categories.map((name) => <Chip key={name} label={name} selected={category === name} onPress={() => setCategory(category === name ? null : name)} />)}
        </View>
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
        ListEmptyComponent={<EmptyState icon="pricetags-outline" title={category ? "Nothing in this category" : "No products yet"} note={data.mine ? "Add products in Manage store." : "Check back soon."} />}
        onRefresh={() => void store.refetch()}
        refreshing={store.isRefetching}
        renderItem={({ item }) => (
          <ProductCard
            product={item}
            width={cardWidth}
            qty={qtyOf(item.id)}
            staff={staff && !data.mine}
            onOpen={() => setOpenProduct(item)}
            onAdd={() => change(item, qtyOf(item.id) + 1)}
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

function ProductCard({ product, width, qty, staff, onOpen, onAdd, onToggleHidden }: { product: StoreProduct; width: number; qty: number; staff: boolean; onOpen: () => void; onAdd: () => void; onToggleHidden: () => void }) {
  const saver = useDataSaverEnabled();
  const photo = smallImageUrl(publicMediaUrl(product.photo_key), width > 300 ? 720 : 480, saver);
  return (
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`${product.name}, ${nairaText(product.price_kobo)}${product.available ? "" : ", out of stock"}`} style={({ pressed }) => [styles.card, { width }, pressed && styles.pressed]}>
      {photo ? <Image source={{ uri: photo }} style={[styles.photo, { height: width }]} contentFit="cover" transition={200} accessibilityIgnoresInvertColors /> : (
        <View style={[styles.photo, styles.photoEmpty, { height: width }]}><Ionicons name="image-outline" size={28} color={colors.silver} /></View>
      )}
      <View style={styles.cardBody}>
        <AppText variant="small" numberOfLines={2} style={styles.bold}>{product.name}</AppText>
        <AppText variant="subtitle" tone="accent">{nairaText(product.price_kobo)}</AppText>
        {product.hidden ? <Badge label="Hidden by staff" tone="danger" /> : !product.available ? <Badge label="Out of stock" tone="warning" /> : null}
        {product.available && !product.hidden ? (
          <Button label={qty ? `In basket · ${qty}` : "Add"} size="sm" variant={qty ? "primary" : "secondary"} icon={qty ? "checkmark" : "add"} onPress={onAdd} />
        ) : null}
        {staff ? <Button label={product.hidden ? "Show" : "Hide"} size="sm" variant="ghost" icon={product.hidden ? "eye-outline" : "eye-off-outline"} onPress={onToggleHidden} /> : null}
      </View>
    </Pressable>
  );
}

function Stepper({ qty, onQty, disabled }: { qty: number; onQty: (qty: number) => void; disabled?: boolean }) {
  return (
    <View style={styles.stepper}>
      <Pressable onPress={() => onQty(qty - 1)} disabled={disabled || qty <= 0} accessibilityRole="button" accessibilityLabel="One less" style={styles.stepBtn}><Ionicons name="remove" size={18} color={colors.heading} /></Pressable>
      <AppText variant="subtitle" style={styles.qty}>{qty}</AppText>
      <Pressable onPress={() => onQty(qty + 1)} disabled={disabled || qty >= 99} accessibilityRole="button" accessibilityLabel="One more" style={styles.stepBtn}><Ionicons name="add" size={18} color={colors.heading} /></Pressable>
    </View>
  );
}

function ProductSheet({ product, qty, onClose, onQty }: { product: StoreProduct | null; qty: number; onClose: () => void; onQty: (qty: number) => void }) {
  const saver = useDataSaverEnabled();
  const width = useContentWidth();
  const photo = product ? savedImageUrl(publicMediaUrl(product.photo_key), 720, saver) : null;
  return (
    <Sheet visible={Boolean(product)} onClose={onClose} title={product?.name ?? ""} subtitle={product ? nairaText(product.price_kobo) : undefined}>
      {product ? (
        <View style={styles.sheetBody}>
          {photo ? <Image source={{ uri: photo }} style={[styles.bigPhoto, { height: Math.min(360, width - spacing.lg * 2) }]} contentFit="cover" accessibilityIgnoresInvertColors /> : null}
          {product.category ? <Badge label={product.category} tone="info" /> : null}
          {product.description ? <AppText variant="body" tone="soft">{product.description}</AppText> : null}
          {product.stock !== null && product.available ? <AppText variant="small" tone="muted">{product.stock} in stock</AppText> : null}
          {product.available && !product.hidden ? (
            <View style={styles.sheetRow}>
              <Stepper qty={qty} onQty={onQty} />
              <Button label={qty ? "Done" : "Add to basket"} icon={qty ? "checkmark" : "bag-add-outline"} onPress={() => { if (!qty) onQty(1); onClose(); }} style={styles.flex} />
            </View>
          ) : <Badge label="Out of stock" tone="warning" />}
        </View>
      ) : null}
    </Sheet>
  );
}

function CheckoutSheet({ visible, store, basket, onQty, onClose, onSent }: { visible: boolean; store: StorePage; basket: BasketLine[]; onQty: (line: BasketLine, qty: number) => void; onClose: () => void; onSent: () => void }) {
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const message = orderMessage(store.name, basket, note, name);
  const wa = whatsappLink(store.whatsapp, message);
  const mail = emailLink(store.email, `Order from EPE LAWA — ${store.name}`, message);
  const tel = telHref(store.phone);
  const send = async (url: string | null) => {
    if (!url) return;
    try {
      await Linking.openURL(url);
      haptic.success();
      if (await confirmDialog({ title: "Did your order go through?", message: "The seller replies with payment and delivery details. Clear your basket?", confirmLabel: "Clear basket", cancelLabel: "Keep it" })) onSent();
    } catch {
      showToast("No app on this phone can open that link.");
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Your basket" subtitle={`${store.name} · ${nairaText(basketTotal(basket))}`}>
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
        <TextField label="Your name (optional)" value={name} onChangeText={setName} maxLength={80} autoComplete="name" />
        <TextField label="Note for the seller (optional)" value={note} onChangeText={setNote} maxLength={500} multiline placeholder="Delivery area, colour, size, when you need it…" />
        <AppText variant="small" tone="muted">You pay the seller directly. EPE LAWA doesn't take payment for orders, so agree on payment and delivery with the seller.</AppText>
        {wa ? <Button label="Checkout on WhatsApp" icon="logo-whatsapp" onPress={() => void send(wa)} fullWidth /> : null}
        {mail ? <Button label="Checkout by email" icon="mail-outline" variant="secondary" onPress={() => void send(mail)} fullWidth /> : null}
        {tel ? <Button label="Call to order" icon="call-outline" variant="secondary" onPress={() => open(tel)} fullWidth /> : null}
        {!wa && !mail && !tel ? <AppText variant="small" tone="danger">This seller has no WhatsApp, email or phone on their listing yet.</AppText> : null}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { paddingHorizontal: spacing.lg, gap: spacing.md },
  flex: { flex: 1, minWidth: 0 },
  head: { gap: spacing.md, marginBottom: spacing.sm },
  identity: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  ownerBar: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.mist },
  contact: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  gridRow: { gap: spacing.md },
  card: { borderRadius: radius.lg, backgroundColor: colors.surface, overflow: "hidden", ...shadow.card },
  pressed: { opacity: 0.9 },
  photo: { width: "100%", backgroundColor: colors.mist },
  photoEmpty: { alignItems: "center", justifyContent: "center" },
  cardBody: { padding: spacing.sm, gap: spacing.xs },
  bold: { fontWeight: "700" },
  basketBar: { position: "absolute", left: spacing.lg, right: spacing.lg },
  basketInner: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 56, paddingHorizontal: spacing.lg, borderRadius: 28, backgroundColor: colors.navy, ...shadow.raised },
  sheetBody: { gap: spacing.md },
  bigPhoto: { width: "100%", borderRadius: radius.lg, backgroundColor: colors.mist },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  stepper: { flexDirection: "row", alignItems: "center", gap: spacing.xs, borderRadius: radius.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, paddingHorizontal: spacing.xs },
  stepBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  qty: { minWidth: 24, textAlign: "center" },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.md },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
