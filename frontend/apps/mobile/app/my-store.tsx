/**
 * Your store — for owners of a live business listing. Open a store, add
 * products (photo, name, price, stock, category, description), and pay the
 * monthly store fee to the EPE LAWA admins. Manual payment (bank transfer) is
 * the default; WhatsApp and email checkout appear when an admin turns them on.
 * An admin confirms every payment, then the store goes live until the paid
 * month ends (reminder three days before; paused, never deleted, after).
 */
import { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Linking, Platform, Pressable, RefreshControl, StyleSheet, Switch, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { Image } from "expo-image";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ScrollView } from "../src/components/ui/scroll";
import { colors, radius, shadow, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Badge } from "../src/components/ui/badge";
import { Button } from "../src/components/ui/button";
import { Chip } from "../src/components/ui/chip";
import { StepSheet } from "../src/components/ui/step-sheet";
import { TextField } from "../src/components/ui/text-field";
import { toggleColors } from "../src/components/ui/settings-rows";
import { confirmDialog, showToast } from "../src/components/ui/dialog";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { EmptyState, ErrorState, Skeleton } from "../src/components/ui/state-views";
import { useAuth } from "../src/stores/auth";
import { useAuthGate } from "../src/lib/auth-intent";
import { errorMessage } from "../src/lib/errors";
import { haptic } from "../src/lib/haptics";
import { publicMediaUrl } from "../src/lib/media";
import { savedImageUrl } from "../src/features/data/images";
import { useDataSaverEnabled } from "../src/features/data/saver";
import { IOS_PLAN_NOTE, useListingPrices } from "../src/features/listings/store-policy";
import {
  createFeeOrder, deleteProduct, deleteStore, fetchMyStores, fetchStore, fetchStoreConfig, openStore, pickAndUploadProductPhoto, saveProduct, sendPaidNote, updateStore,
  type FeeOrder, type MyBusinessStore, type PendingFee, type StoreConfig, type StoreProduct,
} from "../src/features/stores/api";
import { bankLines, emailLink, FEE_METHOD_LABELS, feeMessage, nairaText, parseNaira, storeStatusText, whatsappLink, type FeeMethod } from "../src/features/stores/checkout";
import { inStock, priceRange, stockNote } from "../src/features/stores/browse";
import { openShare } from "../src/components/ui/share-sheet";
import { siteLink } from "../src/lib/config";

const MONTHS = [1, 3, 6, 12];

export default function MyStoreScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const client = useQueryClient();
  const session = useAuth((s) => s.session);
  const gate = useAuthGate();
  const mine = useQuery({ queryKey: ["stores", "mine", session?.user.id], queryFn: fetchMyStores, enabled: Boolean(session), staleTime: 15_000 });
  const config = useQuery({ queryKey: ["stores", "config"], queryFn: fetchStoreConfig, staleTime: 60_000 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const top = insets.top + DETAIL_BAR_HEIGHT + spacing.sm;
  const businesses = mine.data ?? [];
  const selected = businesses.find((b) => b.business_id === selectedId) ?? businesses[0] ?? null;
  const page = useQuery({ queryKey: ["stores", "page", selected?.slug], queryFn: () => fetchStore(selected!.slug), enabled: Boolean(selected?.store) });
  const refresh = async () => { await Promise.all([mine.refetch(), config.refetch(), selected?.store ? page.refetch() : null]); };
  const invalidate = () => client.invalidateQueries({ queryKey: ["stores"] });

  if (!session) {
    return (
      <View style={styles.screen}>
        <DetailHeader title="Your store" />
        <View style={[styles.pad, { paddingTop: top }]}>
          <EmptyState icon="storefront-outline" title="Sign in to sell on EPE LAWA" note="Owners of a live business listing can open a store and list products with prices." actionLabel="Sign in" onAction={() => gate("/my-store")} />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <DetailHeader title="Your store" right={<Button label="All stores" size="sm" variant="ghost" icon="storefront-outline" onPress={() => router.push("/stores" as Href)} />} />
      <ScrollView contentContainerStyle={[styles.pad, { paddingTop: top, paddingBottom: insets.bottom + spacing.xxxl }]} refreshControl={<RefreshControl refreshing={mine.isRefetching} onRefresh={() => void refresh()} progressViewOffset={top} />} keyboardShouldPersistTaps="handled">
        {mine.isPending ? [0, 1].map((i) => <Skeleton key={i} height={140} />) : mine.isError ? (
          <ErrorState error={mine.error} onRetry={() => void mine.refetch()} />
        ) : !businesses.length ? (
          <EmptyState icon="business-outline" title="List your business first" note="A store belongs to a business listing. Add your business; once our team approves it, come back to open your store." actionLabel="Add your business" onAction={() => router.push("/business/submit" as Href)} />
        ) : (
          <>
            {businesses.length > 1 ? (
              <View style={styles.chips}>
                {businesses.map((b) => <Chip key={b.business_id} label={b.name} selected={selected?.business_id === b.business_id} onPress={() => setSelectedId(b.business_id)} />)}
              </View>
            ) : null}
            {selected ? (
              selected.store ? (
                <StoreManager key={selected.business_id} business={selected} config={config.data ?? null} products={page.data?.products ?? null} productsError={page.error} onChanged={invalidate} />
              ) : (
                <OpenStoreCard business={selected} config={config.data ?? null} onOpened={invalidate} />
              )
            ) : null}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function OpenStoreCard({ business, config, onOpened }: { business: MyBusinessStore; config: StoreConfig | null; onOpened: () => void }) {
  const prices = useListingPrices();
  const [busy, setBusy] = useState(false);
  const open = async () => {
    setBusy(true);
    try {
      await openStore(business.business_id);
      haptic.success();
      showToast("Store created. Add your products.");
      onOpened();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.card}>
      <Ionicons name="storefront" size={32} color={colors.royalSteel} />
      <AppText variant="headline">Open a store for {business.name}</AppText>
      <AppText variant="body" tone="soft">List your products with photos and prices. Shoppers order from you on WhatsApp, by email or by phone, and pay you directly.</AppText>
      <AppText variant="body" tone="soft">{prices
        ? `The store fee is ${config ? nairaText(config.fee_kobo) : "set by EPE LAWA"} a month, paid to the EPE LAWA admins. You can add products first and pay when you're ready.`
        : "An EPE LAWA admin switches your store on. You can add products first and ask to go live when you're ready."}</AppText>
      <Button label="Open my store" icon="add-circle-outline" onPress={() => void open()} loading={busy} fullWidth />
    </View>
  );
}

function StoreManager({ business, config, products, productsError, onChanged }: { business: MyBusinessStore; config: StoreConfig | null; products: StoreProduct[] | null; productsError: unknown; onChanged: () => void }) {
  const router = useRouter();
  const store = business.store!;
  const prices = useListingPrices();
  const status = storeStatusText(store, Date.now(), prices);
  const [editing, setEditing] = useState<StoreProduct | "new" | null>(null);
  const [show, setShow] = useState<"all" | "in" | "out">("all");
  const list = products ?? [];
  const inCount = list.filter(inStock).length;
  const range = priceRange(list);
  const visible = show === "all" ? list : list.filter((p) => (show === "in" ? inStock(p) : !inStock(p)));
  const share = () => openShare({ title: business.name, url: siteLink(`/stores/${business.slug}`), text: "Shop my store on EPE LAWA", imageUrl: publicMediaUrl(business.logo_key) });
  const toggle = async (product: StoreProduct) => {
    try {
      await saveProduct(business.business_id, product.id, { name: product.name, description: product.description ?? "", price_kobo: product.price_kobo, stock: product.stock, category: product.category ?? "", is_available: !product.is_available, photo_key: product.photo_key });
      haptic.tap();
      showToast(product.is_available ? `${product.name} marked not available` : `${product.name} is available again`);
      onChanged();
    } catch (error) {
      showToast(errorMessage(error));
    }
  };
  const categories = useMemo(() => {
    const set = new Set<string>(store.categories);
    for (const p of products ?? []) if (p.category) set.add(p.category);
    return [...set];
  }, [store.categories, products]);
  return (
    <>
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <AppText variant="headline" style={styles.flex} numberOfLines={2}>{business.name}</AppText>
          <Badge label={status.label} tone={status.tone} />
        </View>
        <AppText variant="body" tone="soft">{status.note}</AppText>
        {store.suspended_reason ? <AppText variant="small" tone="danger">Reason: {store.suspended_reason}</AppText> : null}
        <View style={styles.statRow}>
          <OwnerStat value={String(list.length)} label="products" />
          <OwnerStat value={String(inCount)} label="in stock" />
          <OwnerStat value={String(list.length - inCount)} label="sold out or off" />
          <OwnerStat value={range ? nairaText(range.low) : "—"} label="lowest price" />
        </View>
        <View style={styles.chips}>
          <Button label="View my store" icon="eye-outline" variant="secondary" onPress={() => router.push(`/stores/${business.slug}` as Href)} style={styles.flex} />
          <Button label="Share" icon="share-social-outline" variant="secondary" onPress={share} disabled={!store.live} style={styles.flex} />
        </View>
        {!store.live ? <AppText variant="small" tone="muted">You can share your store once it is live.</AppText> : null}
      </View>

      {store.status !== "suspended" ? <FeeCard business={business} config={config} onChanged={onChanged} /> : null}

      <View style={styles.sectionHead}>
        <AppText variant="title" style={styles.flex}>Products{products ? ` · ${products.length}` : ""}</AppText>
        <Button label="Add product" size="sm" icon="add" onPress={() => setEditing("new")} disabled={store.status === "suspended"} />
      </View>
      {list.length > 5 ? (
        <View style={styles.chips}>
          <Chip label={`All · ${list.length}`} selected={show === "all"} onPress={() => setShow("all")} />
          <Chip label={`In stock · ${inCount}`} selected={show === "in"} onPress={() => setShow("in")} />
          <Chip label={`Sold out or off · ${list.length - inCount}`} selected={show === "out"} onPress={() => setShow("out")} />
        </View>
      ) : null}
      {products === null ? (productsError ? <ErrorState error={productsError} /> : <Skeleton height={80} />) : !products.length ? (
        <EmptyState icon="pricetags-outline" title="No products yet" note="Add what you sell with a clear photo and price." actionLabel="Add product" onAction={() => setEditing("new")} />
      ) : !visible.length ? (
        <AppText variant="small" tone="muted">No products here.</AppText>
      ) : visible.map((product) => <OwnerProductRow key={product.id} product={product} onPress={() => setEditing(product)} onToggle={store.status === "suspended" ? undefined : () => void toggle(product)} />)}

      <AboutCard business={business} onSaved={onChanged} />

      <DeleteStoreCard business={business} suspended={store.status === "suspended"} productCount={list.length} onDeleted={onChanged} />

      <ProductEditor businessId={business.business_id} product={editing} categories={categories} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); onChanged(); }} />
    </>
  );
}

/** Danger zone: remove the whole store (products, unpaid fee orders, the store page). The business listing stays. */
function DeleteStoreCard({ business, suspended, productCount, onDeleted }: { business: MyBusinessStore; suspended: boolean; productCount: number; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const remove = async () => {
    const products = productCount === 1 ? "its 1 product" : `all ${productCount} products`;
    if (!(await confirmDialog({
      title: `Delete ${business.name}'s store?`,
      message: `This removes the store page, ${products} and any unpaid fee order. Shoppers can't find it any more and it can't be undone. Your business listing stays, and you can open a new, empty store later. Fees already paid are not refunded.`,
      confirmLabel: "Delete store",
      destructive: true,
    }))) return;
    setBusy(true);
    try {
      await deleteStore(business.business_id);
      haptic.success();
      showToast("Store deleted");
      onDeleted();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={[styles.card, styles.dangerCard]}>
      <View style={styles.dangerHead}>
        <Ionicons name="warning-outline" size={20} color={colors.danger} />
        <AppText variant="subtitle" style={styles.flex}>Delete store</AppText>
      </View>
      <AppText variant="small" tone="soft">
        {suspended
          ? "This store is suspended, so it can't be deleted from here. Contact the EPE LAWA team to remove it."
          : "Remove this store completely: its page, products and unpaid fee order. Your business listing is not affected."}
      </AppText>
      <Button label="Delete store" icon="trash-outline" variant="danger" onPress={() => void remove()} loading={busy} disabled={suspended || busy} accessibilityLabel={`Delete ${business.name}'s store`} />
    </View>
  );
}

function OwnerStat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <AppText variant="subtitle" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{value}</AppText>
      <AppText variant="caption" numberOfLines={2}>{label}</AppText>
    </View>
  );
}

function OwnerProductRow({ product, onPress, onToggle }: { product: StoreProduct; onPress: () => void; onToggle?: () => void }) {
  const saver = useDataSaverEnabled();
  const photo = savedImageUrl(publicMediaUrl(product.photo_key), 320, saver);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Edit ${product.name}`} style={({ pressed }) => [styles.productRow, pressed && styles.pressed]}>
      {photo ? <Image source={{ uri: photo }} style={styles.thumb} contentFit="cover" accessibilityIgnoresInvertColors /> : <View style={[styles.thumb, styles.thumbEmpty]}><Ionicons name="image-outline" size={20} color={colors.silver} /></View>}
      <View style={styles.flex}>
        <AppText variant="subtitle" numberOfLines={1}>{product.name}</AppText>
        <AppText variant="small" tone="accent">{nairaText(product.price_kobo)}</AppText>
        <AppText variant="caption" numberOfLines={1}>{[product.category, product.stock !== null ? `${product.stock} in stock` : null].filter(Boolean).join(" · ") || " "}</AppText>
        {product.hidden ? <Badge label="Hidden by staff" tone="danger" /> : stockNote(product) ? <Badge label={product.is_available ? stockNote(product)! : "Not available"} tone="warning" /> : null}
      </View>
      {onToggle && !product.hidden ? (
        <Switch value={product.is_available} onValueChange={onToggle} {...toggleColors} accessibilityLabel={`${product.name} available to order`} />
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={colors.silver} />
    </Pressable>
  );
}

function FeeCard({ business, config, onChanged }: { business: MyBusinessStore; config: StoreConfig | null; onChanged: () => void }) {
  const methods = (["manual", "whatsapp", "email"] as FeeMethod[]).filter((m) => config?.[m]);
  const [months, setMonths] = useState(1);
  const [method, setMethod] = useState<FeeMethod>("manual");
  const [order, setOrder] = useState<FeeOrder | PendingFee | null>(business.pending);
  const [busy, setBusy] = useState(false);
  // iPhones never show the fee, bank details or payment options unless the admin allows it (store-policy.ts).
  const prices = useListingPrices();
  useEffect(() => { setOrder(business.pending); }, [business.pending]);
  useEffect(() => { if (methods.length && !methods.includes(method)) setMethod(methods[0]!); }, [methods, method]);
  if (!config) return <Skeleton height={160} />;
  const live = business.store?.live;

  const start = async () => {
    setBusy(true);
    try {
      const created = await createFeeOrder(business.business_id, months, method);
      haptic.success();
      setOrder(created);
      onChanged();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  if (order && !prices) return <AgreedFeeCard order={order} live={Boolean(live)} />;
  if (order) return <PendingFeeCard order={order} config={config} storeName={business.name} onRestart={() => setOrder(null)} onChanged={onChanged} />;
  if (!prices) return (
    <View style={styles.card}>
      <AppText variant="title">{live ? "Keep your store live" : "Go live"}</AppText>
      <AppText variant="body" tone="soft">{IOS_PLAN_NOTE} Send a request and an EPE LAWA admin will contact you, then switch your store on{live ? " for longer" : ""}.</AppText>
      <Button label="Ask to go live" icon="send-outline" onPress={() => void start()} loading={busy} disabled={!methods.length} fullWidth />
      {!methods.length ? <AppText variant="small" tone="muted">Requests are paused right now. Please check back later.</AppText> : null}
    </View>
  );
  return (
    <View style={styles.card}>
      <AppText variant="title">{live ? "Renew your store" : "Pay the store fee"}</AppText>
      <AppText variant="body" tone="soft">{nairaText(config.fee_kobo)} a month, paid to the EPE LAWA admins. Your store goes live once an admin confirms your payment{live ? "; extra months are added to the end of your current month" : ""}.</AppText>
      <AppText variant="label" tone="muted">How many months</AppText>
      <View style={styles.chips}>
        {MONTHS.map((m) => <Chip key={m} label={`${m} month${m === 1 ? "" : "s"}`} selected={months === m} onPress={() => setMonths(m)} />)}
      </View>
      <AppText variant="label" tone="muted">How to pay</AppText>
      {methods.length ? methods.map((m) => (
        <Pressable key={m} onPress={() => setMethod(m)} accessibilityRole="radio" accessibilityState={{ selected: method === m }} style={[styles.method, method === m && styles.methodOn]}>
          <Ionicons name={method === m ? "radio-button-on" : "radio-button-off"} size={20} color={method === m ? colors.royalSteel : colors.silver} />
          <View style={styles.flex}>
            <AppText variant="subtitle">{FEE_METHOD_LABELS[m].title}</AppText>
            <AppText variant="small" tone="muted">{FEE_METHOD_LABELS[m].note}</AppText>
          </View>
        </Pressable>
      )) : <AppText variant="small" tone="danger">Payments are paused right now. Please check back later.</AppText>}
      {config.note ? <AppText variant="small" tone="muted">{config.note}</AppText> : null}
      <Button label={`Continue · ${nairaText(config.fee_kobo * months)}`} icon="arrow-forward" onPress={() => void start()} loading={busy} disabled={!methods.length} fullWidth />
    </View>
  );
}

/** iPhone: the request is in; the plan is agreed with the admin outside the app. */
function AgreedFeeCard({ order, live }: { order: FeeOrder | PendingFee; live: boolean }) {
  return (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <AppText variant="title" style={styles.flex}>Request sent</AppText>
        <Badge label="Waiting" tone="info" />
      </View>
      <AppText variant="body" tone="soft">Reference {order.reference}. An EPE LAWA admin will contact you to agree your plan, then switch your store on{live ? " for longer" : ""}. You'll get a notification.</AppText>
    </View>
  );
}

function PendingFeeCard({ order, config, storeName, onRestart, onChanged }: { order: FeeOrder | PendingFee; config: StoreConfig; storeName: string; onRestart: () => void; onChanged: () => void }) {
  const [reference, setReference] = useState(order.payer_reference ?? "");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(Boolean(order.payer_reference));
  const bank = bankLines(config.bank_details);
  const message = feeMessage(order, storeName, reference);
  const wa = whatsappLink(config.admin_whatsapp, message);
  const mail = emailLink(config.admin_email, `Store fee ${order.reference} — ${storeName}`, message);
  const open = (url: string | null) => url && void Linking.openURL(url).catch(() => showToast("No app on this phone can open that link."));
  const copy = async (text: string, what: string) => { await Clipboard.setStringAsync(text); haptic.tap(); showToast(`${what} copied`); };
  const paid = async () => {
    if (reference.trim().length < 3) { showToast("Enter the reference from your bank transfer."); return; }
    setBusy(true);
    try {
      await sendPaidNote(order.id, reference);
      setSent(true);
      haptic.success();
      showToast("Thanks. An admin will confirm your payment soon.");
      onChanged();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <AppText variant="title" style={styles.flex}>Waiting for payment</AppText>
        <Badge label={FEE_METHOD_LABELS[order.method].title} tone="info" />
      </View>
      <Pressable onPress={() => void copy(order.reference, "Reference")} accessibilityRole="button" accessibilityLabel={`Reference ${order.reference}. Copy`} style={styles.refBox}>
        <View style={styles.flex}>
          <AppText variant="caption">Reference</AppText>
          <AppText variant="headline">{order.reference}</AppText>
        </View>
        <View style={styles.alignEnd}>
          <AppText variant="caption">{order.months} month{order.months === 1 ? "" : "s"}</AppText>
          <AppText variant="title">{nairaText(order.amount_kobo)}</AppText>
        </View>
      </Pressable>
      {order.method === "manual" ? (
        <>
          {bank.length ? (
            <View style={styles.bank}>
              <AppText variant="small" tone="muted">Transfer to</AppText>
              {bank.map((line) => <AppText key={line} variant="subtitle" selectable>{line}</AppText>)}
              <Button label="Copy account number" size="sm" variant="ghost" icon="copy-outline" onPress={() => void copy(config.bank_details?.account_number ?? "", "Account number")} />
            </View>
          ) : <AppText variant="small" tone="muted">The admin shares the bank details. Message them on WhatsApp or by email below.</AppText>}
          <AppText variant="small" tone="muted">Use {order.reference} as the transfer description so the admin can match it.</AppText>
          <TextField label="Transfer reference" value={reference} onChangeText={(v) => { setReference(v); setSent(false); }} maxLength={120} placeholder="From your bank app" autoCapitalize="characters" />
          <Button label={sent ? "Sent — waiting for an admin" : "I've paid"} icon={sent ? "checkmark-circle" : "send-outline"} onPress={() => void paid()} loading={busy} disabled={sent} fullWidth />
        </>
      ) : null}
      {order.method === "whatsapp" || (order.method === "manual" && wa) ? (
        <Button label={order.method === "whatsapp" ? "Checkout on WhatsApp" : "Send proof on WhatsApp"} icon="logo-whatsapp" variant={order.method === "whatsapp" ? "primary" : "secondary"} onPress={() => open(wa)} disabled={!wa} fullWidth />
      ) : null}
      {order.method === "email" || (order.method === "manual" && mail) ? (
        <Button label={order.method === "email" ? "Checkout by email" : "Send proof by email"} icon="mail-outline" variant={order.method === "email" ? "primary" : "secondary"} onPress={() => open(mail)} disabled={!mail} fullWidth />
      ) : null}
      {order.method === "whatsapp" && !wa ? <AppText variant="small" tone="danger">The admin WhatsApp number isn't set yet. Choose another way to pay.</AppText> : null}
      <AppText variant="small" tone="muted">Your store goes live as soon as an admin confirms the payment. You'll get a notification.</AppText>
      <Button label="Change months or payment option" size="sm" variant="ghost" icon="refresh-outline" onPress={onRestart} />
    </View>
  );
}

function AboutCard({ business, onSaved }: { business: MyBusinessStore; onSaved: () => void }) {
  const [about, setAbout] = useState(business.store?.about ?? "");
  const [cats, setCats] = useState((business.store?.categories ?? []).join(", "));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await updateStore(business.business_id, about, cats.split(",").map((c) => c.trim()).filter(Boolean));
      haptic.success();
      showToast("Store details saved");
      onSaved();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.card}>
      <AppText variant="title">Store details</AppText>
      <TextField label="About your store" value={about} onChangeText={setAbout} maxLength={1000} multiline placeholder="What you sell, delivery areas, opening days…" hint={`${about.length} of 1000`} />
      <TextField label="Categories" value={cats} onChangeText={setCats} maxLength={600} placeholder="Fish, Seafood, Frozen" hint="Separate with commas. Shoppers filter your products by these." />
      <Button label="Save details" icon="save-outline" variant="secondary" onPress={() => void save()} loading={busy} fullWidth />
    </View>
  );
}

function ProductEditor({ businessId, product, categories, onClose, onSaved }: { businessId: string; product: StoreProduct | "new" | null; categories: string[]; onClose: () => void; onSaved: () => void }) {
  const existing = product && product !== "new" ? product : null;
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [available, setAvailable] = useState(true);
  const [photoKey, setPhotoKey] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setName(existing?.name ?? "");
    setPrice(existing ? String(existing.price_kobo / 100) : "");
    setStock(existing?.stock !== null && existing?.stock !== undefined ? String(existing.stock) : "");
    setCategory(existing?.category ?? "");
    setDescription(existing?.description ?? "");
    setAvailable(existing?.is_available ?? true);
    setPhotoKey(existing?.photo_key ?? null);
  }, [product]); // eslint-disable-line react-hooks/exhaustive-deps
  const priceKobo = parseNaira(price);
  const stockValue = stock.trim() === "" ? null : /^\d{1,6}$/.test(stock.trim()) ? Number(stock.trim()) : NaN;
  const problem = !name.trim() ? "Give the product a name." : priceKobo === null ? "Enter a price in naira, for example 4500." : Number.isNaN(stockValue) ? "Stock must be a whole number, or leave it empty." : null;

  const pick = async () => {
    setUploading(true);
    try {
      const key = await pickAndUploadProductPhoto(businessId);
      if (key) setPhotoKey(key);
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setUploading(false);
    }
  };
  const save = async () => {
    if (problem) { showToast(problem); return; }
    setBusy(true);
    try {
      await saveProduct(businessId, existing?.id ?? null, { name: name.trim(), description, price_kobo: priceKobo!, stock: stockValue as number | null, category, is_available: available, photo_key: photoKey });
      haptic.success();
      showToast(existing ? "Product saved" : "Product added");
      onSaved();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!existing || !(await confirmDialog({ title: "Delete this product?", message: "Shoppers won't see it any more.", confirmLabel: "Delete", destructive: true }))) return;
    setBusy(true);
    try {
      await deleteProduct(existing.id);
      showToast("Product deleted");
      onSaved();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const photoUrl = publicMediaUrl(photoKey);
  // Three short steps with Back / Next pinned at the bottom, so "Add product" is always on screen (T143).
  const nameProblem = !name.trim() ? "Give the product a name." : null;
  const priceProblem = priceKobo === null ? "Enter a price in naira, for example 4500." : Number.isNaN(stockValue) ? "Stock must be a whole number, or leave it empty." : null;
  return (
    <StepSheet
      visible={product !== null}
      onClose={onClose}
      title={existing ? "Edit product" : "Add product"}
      finishLabel={existing ? "Save product" : "Add product"}
      onFinish={() => void save()}
      busy={busy}
      disabled={uploading}
      extra={existing ? <Button label="Delete product" icon="trash-outline" variant="ghost" onPress={() => void remove()} disabled={busy} fullWidth /> : null}
      steps={[
        {
          label: "Photo and name",
          problem: nameProblem,
          content: (
            <>
              <Pressable onPress={() => void pick()} accessibilityRole="button" accessibilityLabel={photoKey ? "Change photo" : "Add photo"} style={styles.photoPick} disabled={uploading}>
                {photoUrl ? <Image source={{ uri: photoUrl }} style={styles.photoPreview} contentFit="cover" accessibilityIgnoresInvertColors /> : (
                  <View style={styles.photoEmpty}>
                    <Ionicons name={uploading ? "cloud-upload-outline" : "camera-outline"} size={28} color={colors.royalSteel} />
                    <AppText variant="small" tone="accent">{uploading ? "Uploading…" : "Add a photo"}</AppText>
                  </View>
                )}
              </Pressable>
              {photoKey ? (
                <View style={styles.chips}>
                  <Button label={uploading ? "Uploading…" : "Change photo"} size="sm" variant="secondary" icon="image-outline" onPress={() => void pick()} disabled={uploading} />
                  <Button label="Remove photo" size="sm" variant="ghost" icon="trash-outline" onPress={() => setPhotoKey(null)} />
                </View>
              ) : null}
              <TextField label="Name" value={name} onChangeText={setName} maxLength={160} placeholder="Croaker fish (1 kg)" />
            </>
          ),
        },
        {
          label: "Price and stock",
          problem: priceProblem,
          content: (
            <>
              <TextField label="Price (₦)" value={price} onChangeText={(v) => setPrice(v.replace(/[^\d.,]/g, ""))} keyboardType="decimal-pad" placeholder="4500" hint={priceKobo !== null ? nairaText(priceKobo) : undefined} />
              <TextField label="Stock (optional)" value={stock} onChangeText={(v) => setStock(v.replace(/\D/g, ""))} keyboardType="number-pad" placeholder="Leave empty if you don't count" hint="At 0 the product shows as out of stock." />
              <View style={styles.rowBetween}>
                <View style={styles.flex}>
                  <AppText variant="subtitle">Available to order</AppText>
                  <AppText variant="small" tone="muted">Turn off to keep it listed as out of stock.</AppText>
                </View>
                <Switch value={available} onValueChange={setAvailable} {...toggleColors} accessibilityLabel="Available to order" />
              </View>
            </>
          ),
        },
        {
          label: "Category and description",
          problem: problem,
          content: (
            <>
              <TextField label="Category (optional)" value={category} onChangeText={setCategory} maxLength={60} placeholder="Fish" />
              {categories.length ? (
                <View style={styles.chips}>{categories.slice(0, 12).map((c) => <Chip key={c} label={c} selected={category === c} onPress={() => setCategory(category === c ? "" : c)} />)}</View>
              ) : null}
              <TextField label="Description (optional)" value={description} onChangeText={setDescription} maxLength={4000} multiline placeholder="Size, colour, freshness, delivery…" />
            </>
          ),
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  pad: { paddingHorizontal: spacing.lg, gap: spacing.lg },
  flex: { flex: 1, minWidth: 0 },
  alignEnd: { alignItems: "flex-end" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  card: { gap: spacing.md, padding: spacing.lg, borderRadius: radius.card, backgroundColor: colors.surface, ...shadow.card },
  dangerCard: { marginTop: spacing.md, borderWidth: 1, borderColor: colors.danger + "40" },
  dangerHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  rowBetween: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  statRow: { flexDirection: "row", gap: spacing.sm },
  stat: { flex: 1, minWidth: 0, gap: 2, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.mist },
  sectionHead: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.sm },
  productRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface, ...shadow.card },
  pressed: { opacity: 0.9 },
  thumb: { width: 56, height: 56, borderRadius: radius.md, backgroundColor: colors.mist },
  thumbEmpty: { alignItems: "center", justifyContent: "center" },
  method: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.hairline },
  methodOn: { borderColor: colors.royalSteel, backgroundColor: colors.mist },
  refBox: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.mist },
  bank: { gap: 2, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.hairline },
  photoPick: { borderRadius: radius.lg, overflow: "hidden" },
  photoPreview: { width: "100%", aspectRatio: 1.5, backgroundColor: colors.mist },
  photoEmpty: { width: "100%", aspectRatio: 2.2, alignItems: "center", justifyContent: "center", gap: spacing.xs, backgroundColor: colors.mist, borderRadius: radius.lg },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
