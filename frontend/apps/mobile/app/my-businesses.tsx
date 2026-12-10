/**
 * Your businesses — every listing the member sent, its review status and, for
 * one that was declined, the reviewer's reason with an "Edit and send again"
 * sheet. Same data and rules as epelawa.com/dashboard/businesses.
 */
import { SubTabSwipe, SwipeChipRow } from "../src/components/ui/sub-tab-swipe";
import { useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, RefreshControl, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ScrollView } from "../src/components/ui/scroll";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Badge } from "../src/components/ui/badge";
import { Button } from "../src/components/ui/button";
import { Chip } from "../src/components/ui/chip";
import { Sheet } from "../src/components/ui/sheet";
import { TextField } from "../src/components/ui/text-field";
import { DETAIL_BAR_HEIGHT, DetailHeader } from "../src/components/ui/detail-header";
import { EmptyState, ErrorState, Skeleton } from "../src/components/ui/state-views";
import { showToast } from "../src/components/ui/dialog";
import { useAuth } from "../src/stores/auth";
import { useAuthGate } from "../src/lib/auth-intent";
import { errorMessage } from "../src/lib/errors";
import { relativeTime } from "../src/lib/dates";
import { haptic } from "../src/lib/haptics";
import { fetchSubmitCategories } from "../src/features/discover/submit";
import { OrderCard } from "../src/features/listings/order-card";
import { useListingPrices } from "../src/features/listings/store-policy";
import { dueKobo, fetchMyOrders, fetchPlans, renewListing, type Order } from "../src/features/listings/api";
import { durationLabel, listingLifecycle, MY_LISTING_TABS, naira } from "../src/features/listings/format";
import {
  draftFrom, fetchMyBusinesses, resubmitBusiness, statusLabel, validateResubmit,
  type MyBusiness, type ResubmitDraft, type ResubmitKey,
} from "../src/features/discover/my-businesses";

export default function MyBusinessesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const session = useAuth((state) => state.session);
  const gate = useAuthGate();
  const [editingState, setEditingState] = useState<{ owner: string; business: MyBusiness } | null>(null);
  // Only the member who opened the sheet ever sees it (the session can end and
  // another member sign in while this screen stays mounted).
  const editing = editingState && editingState.owner === session?.user.id ? editingState.business : null;
  const setEditing = (business: MyBusiness | null) => setEditingState(business && session ? { owner: session.user.id, business } : null);
  const list = useQuery({ queryKey: ["my-businesses", session?.user.id], queryFn: fetchMyBusinesses, enabled: Boolean(session) });
  const orders = useQuery({ queryKey: ["my-businesses", "orders", session?.user.id], queryFn: fetchMyOrders, enabled: Boolean(session), refetchInterval: 60_000 });
  const [renewing, setRenewing] = useState<MyBusiness | null>(null);
  const latestOrder = (businessId: string) => (orders.data ?? []).find((order) => order.business_id === businessId) ?? null;
  const top = insets.top + DETAIL_BAR_HEIGHT + spacing.sm;
  // Status tabs: swipe or tap between them (the chip row follows).
  const [tabIndex, setTabIndex] = useState(0);
  const tab = MY_LISTING_TABS[tabIndex]?.key ?? "all";
  const tabCounts = (list.data ?? []).reduce<Record<string, number>>((acc, item) => {
    const key = listingLifecycle(item.status, latestOrder(item.id)?.status);
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
  const tabItems = MY_LISTING_TABS.map((t) => ({ key: t.key, label: t.key === "all" || !tabCounts[t.key] ? t.label : `${t.label} · ${tabCounts[t.key]}` }));
  const shown = tab === "all" ? (list.data ?? []) : (list.data ?? []).filter((item) => listingLifecycle(item.status, latestOrder(item.id)?.status) === tab);

  if (!session) {
    return (
      <View style={styles.screen}>
        <DetailHeader title="My Listings" />
        <View style={[styles.center, { paddingTop: top }]}>
          <EmptyState icon="storefront-outline" title="Sign in to see your listings" note="Track the businesses you added and fix any our team sent back." actionLabel="Sign in" onAction={() => gate("/my-businesses")} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <DetailHeader title="My Listings" />
      {list.isPending ? (
        <View style={[styles.pad, { paddingTop: top }]}>{[0, 1].map((i) => <Skeleton key={i} height={120} />)}</View>
      ) : list.isError ? (
        <View style={{ paddingTop: top, flex: 1 }}><ErrorState error={list.error} title="Your listings didn’t load" onRetry={() => void list.refetch()} /></View>
      ) : (
        <SubTabSwipe index={tabIndex} count={MY_LISTING_TABS.length} onChange={setTabIndex} style={{ paddingTop: top }} header={
          <SwipeChipRow items={tabItems} index={tabIndex} onChange={setTabIndex} accessibilityLabel="Listing status" style={styles.tabs} />
        }>
        <FlatList
          data={shown}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingTop: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + spacing.xxl, gap: spacing.md }}
          refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void Promise.all([list.refetch(), orders.refetch()])} />}
          ListHeaderComponent={<AppText variant="small" tone="muted">Listings you added to the business directory. Our team reviews each one before it goes live.</AppText>}
          ListEmptyComponent={tab !== "all" && list.data?.length ? <EmptyState icon="file-tray-outline" title="Nothing here" note="No listing is in this stage right now. Swipe to see the others." /> : <EmptyState icon="storefront-outline" title="No listings yet" note="Add your shop, salon, school or service so people in Epe can find it." actionLabel="Add your business" onAction={() => router.push("/business/submit" as Href)} />}
          ListFooterComponent={list.data?.length ? <Button label="Add another business" variant="secondary" icon="add" onPress={() => router.push("/business/submit" as Href)} /> : undefined}
          renderItem={({ item }) => <ListingCard business={item} order={latestOrder(item.id)} onRenew={() => setRenewing(item)} onEdit={() => setEditing(item)} onOpen={item.slug ? () => router.push(`/business/${item.slug}` as Href) : undefined} />}
        />
        </SubTabSwipe>
      )}
      {renewing ? <RenewSheet business={renewing} onClose={() => setRenewing(null)} /> : null}
      {editing ? <ResubmitSheet business={editing} accessToken={session.access_token} onClose={() => setEditing(null)} /> : null}
    </View>
  );
}

/** Owners can edit these; edits to a live listing are approved automatically. */
const EDITABLE = new Set(["published", "submitted", "reviewing", "delisted"]);

function ListingCard({ business, order, onEdit, onOpen, onRenew }: { business: MyBusiness; order: Order | null; onEdit: () => void; onOpen?: () => void; onRenew: () => void }) {
  const status = statusLabel(business.status);
  const declined = business.status === "rejected";
  return (
    <View style={[styles.card, declined && styles.cardDeclined]}>
      <View style={styles.row}>
        <AppText variant="subtitle" style={styles.flex} numberOfLines={2}>{business.name}</AppText>
        <Badge label={status.label} tone={status.tone} />
      </View>
      <AppText variant="caption">
        {[business.area, `Sent ${relativeTime(business.created_at)}`, business.reviewed_at ? `Reviewed ${relativeTime(business.reviewed_at)}` : null].filter(Boolean).join(" · ")}
      </AppText>
      {declined ? (
        <View style={styles.note}>
          <AppText variant="label" tone="danger">What to change</AppText>
          <AppText variant="small">{business.review_note || "Our team did not leave a reason. Check the details and send it again."}</AppText>
        </View>
      ) : business.status === "published" ? (
        <AppText variant="small" tone="muted">Live in the business directory.</AppText>
      ) : business.status === "archived" ? (
        <AppText variant="small" tone="muted">No longer shown in the directory.</AppText>
      ) : (
        <AppText variant="small" tone="muted">Our team will review it soon. You will get a notification when it is decided.</AppText>
      )}
      {order ? (
        <OrderCard
          status={order.status}
          startsAt={order.starts_at}
          endsAt={order.ends_at}
          paidKobo={order.amount_paid_kobo}
          dueKobo={dueKobo(order)}
          onRenew={onRenew}
          order={{
            reference: order.reference,
            businessName: business.name,
            planName: order.plan_snapshot?.name ?? null,
            durationHours: order.duration_hours,
            totalKobo: dueKobo(order),
            startMode: order.start_mode,
            startAt: order.requested_start_at,
            custom: order.custom_request,
          }}
        />
      ) : null}
      {declined ? <Button label="Edit and send again" icon="create-outline" onPress={onEdit} /> : EDITABLE.has(business.status) ? <Button label="Edit listing" variant="secondary" icon="create-outline" onPress={onEdit} /> : null}
      {business.status === "published" && onOpen ? <Button label="View listing" variant="ghost" icon="open-outline" onPress={onOpen} /> : null}
    </View>
  );
}

function RenewSheet({ business, onClose }: { business: MyBusiness; onClose: () => void }) {
  const client = useQueryClient();
  const plans = useQuery({ queryKey: ["listings", "plans"], queryFn: fetchPlans, staleTime: 5 * 60_000 });
  const prices = useListingPrices();
  const [planId, setPlanId] = useState<string | null>(null);
  const [promo, setPromo] = useState("");
  const [custom, setCustom] = useState("");
  const renew = useMutation({
    mutationFn: () => renewListing(business.id, planId, promo, custom),
    onSuccess: (result) => {
      haptic.success();
      showToast(prices ? `Renewal ${result.reference} started. Chat with the admin on WhatsApp to pay; the time is added on top.` : `Renewal ${result.reference} started. The admin will contact you; the time is added on top.`, { icon: "checkmark-circle", durationMs: 6000 });
      void client.invalidateQueries({ queryKey: ["my-businesses"] });
      onClose();
    },
    onError: (error) => { haptic.error(); showToast(errorMessage(error), { icon: "alert-circle" }); },
  });
  return (
    <Sheet visible onClose={onClose} title={`Renew ${business.name}`} subtitle={prices ? "New time is added on top of what is left. Today’s prices apply." : "New time is added on top of what is left."} scroll footer={<Button label="Start renewal" icon="refresh" loading={renew.isPending} disabled={!planId && custom.trim().length < 5} onPress={() => renew.mutate()} />}>
      <View style={styles.chips}>
        {(plans.data ?? []).map((plan) => (
          <Chip key={plan.id} label={`${plan.name} · ${durationLabel(plan.duration_hours)}${prices && plan.price_kobo > 0 ? ` · ${naira(plan.price_kobo)}` : ""}`} selected={planId === plan.id} onPress={() => setPlanId(plan.id)} />
        ))}
        <Chip label="Custom / Negotiate" selected={planId === null} onPress={() => setPlanId(null)} />
      </View>
      {planId && prices ? (
        <TextField label="Promo code" value={promo} onChangeText={(v) => setPromo(v.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24))} autoCapitalize="characters" />
      ) : planId ? null : (
        <TextField label="What do you need?" value={custom} onChangeText={(v) => setCustom(v.slice(0, 1000))} multiline />
      )}
    </Sheet>
  );
}

const FIELDS: { key: Exclude<ResubmitKey, "category_id">; label: string; max: number; multiline?: boolean; keyboard?: "phone-pad" | "email-address" | "url" }[] = [
  { key: "name", label: "Business name *", max: 160 },
  { key: "description", label: "What do you offer?", max: 4000, multiline: true },
  { key: "area", label: "Area / town", max: 160 },
  { key: "address", label: "Street address", max: 300 },
  { key: "landmark", label: "Landmark", max: 200 },
  { key: "phone", label: "Phone", max: 24, keyboard: "phone-pad" },
  { key: "whatsapp", label: "WhatsApp", max: 24, keyboard: "phone-pad" },
  { key: "email", label: "Business email", max: 254, keyboard: "email-address" },
  { key: "website", label: "Website", max: 2048, keyboard: "url" },
];

function ResubmitSheet({ business, accessToken, onClose }: { business: MyBusiness; accessToken: string; onClose: () => void }) {
  const client = useQueryClient();
  const declined = business.status === "rejected";
  const live = business.status === "published";
  const [draft, setDraft] = useState<ResubmitDraft>(() => draftFrom(business));
  const [errors, setErrors] = useState<Partial<Record<ResubmitKey, string>>>({});
  const categories = useQuery({ queryKey: ["business-submit-categories"], queryFn: fetchSubmitCategories, staleTime: 3_600_000 });
  const send = useMutation({
    mutationFn: () => resubmitBusiness(business.id, draft, accessToken),
    onSuccess: (message) => {
      haptic.success();
      showToast(message, { icon: "checkmark-circle" });
      void client.invalidateQueries({ queryKey: ["my-businesses"] });
      onClose();
    },
    onError: (error) => { haptic.error(); showToast(errorMessage(error), { icon: "alert-circle" }); },
  });
  const set = (key: ResubmitKey, value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const submit = () => {
    const found = validateResubmit(draft);
    setErrors(found);
    if (Object.keys(found).length) { haptic.warning(); return; }
    send.mutate();
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title={declined ? "Edit and send again" : "Edit listing"}
      subtitle={declined ? (business.review_note ? `Reviewer: ${business.review_note}` : "Fix the details, then send it back for review.") : live ? "Changes to a live listing are approved automatically and show straight away." : "Update the details while it waits for review."}
      footer={<Button label={declined ? "Send for review" : "Save changes"} icon={declined ? "send" : "checkmark"} loading={send.isPending} onPress={submit} fullWidth />}
    >
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.sheetFill}>
        <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
          {FIELDS.slice(0, 1).map((field) => <Field key={field.key} field={field} value={draft[field.key]} error={errors[field.key]} onChange={(v) => set(field.key, v)} />)}
          <AppText variant="caption">Category *</AppText>
          <View style={styles.chips}>
            {(categories.data ?? []).map((category) => (
              <Chip key={category.id} label={category.label} selected={draft.category_id === category.id} onPress={() => set("category_id", category.id)} />
            ))}
            {categories.isError ? <AppText variant="caption" tone="danger" onPress={() => void categories.refetch()}>Categories didn’t load — tap to retry</AppText> : null}
          </View>
          {errors.category_id ? <AppText variant="caption" tone="danger">{errors.category_id}</AppText> : null}
          {FIELDS.slice(1).map((field) => <Field key={field.key} field={field} value={draft[field.key]} error={errors[field.key]} onChange={(v) => set(field.key, v)} />)}
          <AppText variant="caption">{declined ? "Opening hours and the logo stay as they were. Sending it again puts the listing back in the review queue." : "Opening hours and the logo stay as they were."}</AppText>
        </ScrollView>
      </KeyboardAvoidingView>
    </Sheet>
  );
}

function Field({ field, value, error, onChange }: { field: (typeof FIELDS)[number]; value: string; error?: string; onChange: (value: string) => void }) {
  return (
    <TextField
      label={field.label}
      value={value}
      onChangeText={(v) => onChange(v.slice(0, field.max))}
      multiline={field.multiline}
      keyboardType={field.keyboard}
      autoCapitalize={field.keyboard && field.keyboard !== "phone-pad" ? "none" : undefined}
      error={error}
      hint={field.multiline ? `${value.length}/${field.max}` : undefined}
    />
  );
}

const styles = StyleSheet.create({
  tabs: { paddingHorizontal: spacing.lg },
  screen: { flex: 1, backgroundColor: colors.surface },
  center: { flex: 1, justifyContent: "center", paddingHorizontal: spacing.lg },
  pad: { paddingHorizontal: spacing.lg, gap: spacing.md },
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm },
  card: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline, backgroundColor: colors.surface },
  cardDeclined: { borderLeftWidth: 4, borderLeftColor: colors.danger },
  note: { gap: 2, padding: spacing.sm, borderRadius: radius.md, backgroundColor: colors.dangerSoft },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs },
  // Shrinks to the space the sheet has left above its pinned footer (also on a phone turned sideways).
  sheetFill: { flexShrink: 1, minHeight: 0 },
  sheetScroll: { flexShrink: 1 },
  sheetBody: { gap: spacing.md, paddingBottom: spacing.xl },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
