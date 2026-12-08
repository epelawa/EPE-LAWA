/**
 * Admin mode → Paid listings. Orders (filters, search, open the review),
 * Revenue (period totals, by method and plan, CSV / PDF export), Plan Manager
 * (plans with Featured / Most popular, add-ons, promo codes; category or town
 * pricing; price changes apply to new orders only) and Listing settings (the
 * admin WhatsApp number, bank details and payment note shown to owners).
 */
import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { SearchBar } from "../../src/components/ui/search-bar";
import { showToast } from "../../src/components/ui/dialog";
import { colors, radius, spacing } from "../../src/theme";
import { supabase } from "../../src/lib/supabase";
import { haptic } from "../../src/lib/haptics";
import { adminErrorText, staffRows } from "../../src/features/admin/api";
import { can, useAdminMode } from "../../src/features/admin/mode";
import { Actions, AdminGate, AdminScreen, Card, DraftRestored, Empty, Failed, Loading, Meta, Pill, Section, Segmented, ToggleRow, type Tone, useAdminSwipe } from "../../src/features/admin/ui";
import { useFormDraft } from "../../src/lib/form-drafts";
import { Choice, Field, RowLink } from "../../src/features/admin/form";
import { fetchListingSettings, saveCatalog, saveSetting, staffOrders, staffRevenue, type Addon, type Plan, type Promo } from "../../src/features/listings/api";
import { durationLabel, naira, orderStatusLabel, orderStatusTone, parseNaira, watDateTime } from "../../src/features/listings/format";
import { sharePdf, shareCsv } from "../../src/features/listings/export";

type Tab = "orders" | "revenue" | "plans" | "settings";
const FILTERS = [
  { value: "pending", label: "To do" },
  { value: "active", label: "Live" },
  { value: "awaiting_payment", label: "Awaiting pay" },
  { value: "expired", label: "Expired" },
  { value: "", label: "All" },
] as const;

export default function AdminListings() {
  return (
    <AdminGate capability="business.review">
      <Listings />
    </AdminGate>
  );
}

function Listings() {
  const capabilities = useAdminMode((s) => s.capabilities);
  const finance = can(capabilities, "order.manage");
  const full = can(capabilities, "admin.access");
  const [tab, setTab] = useState<Tab>("orders");
  const options = [
    { value: "orders" as const, label: "Orders" },
    ...(finance ? [{ value: "revenue" as const, label: "Revenue" }, { value: "plans" as const, label: "Plans" }] : []),
    ...(full ? [{ value: "settings" as const, label: "Settings" }] : []),
  ];
  return (
    <AdminScreen title="Paid listings" subtitle="Orders, payments, plans and revenue">
      {/* On Orders the swipe walks the status filters first, then continues to the next tab. */}
      <Segmented swipe={tab !== "orders"} value={tab} onChange={setTab} options={options} />
      {tab === "orders" ? <Orders onNext={options[1] ? () => setTab(options[1].value) : undefined} /> : tab === "revenue" ? <Revenue /> : tab === "plans" ? <PlanManager /> : <Settings />}
    </AdminScreen>
  );
}

function Orders({ onNext }: { onNext?: () => void }) {
  const router = useRouter();
  const [status, setStatus] = useState<string>("pending");
  const statusIndex = Math.max(0, FILTERS.findIndex((filter) => filter.value === status));
  useAdminSwipe({
    index: statusIndex,
    count: FILTERS.length,
    onChange: (next) => setStatus(FILTERS[next]?.value ?? ""),
    onEdge: (dir) => {
      if (dir !== 1 || !onNext) return false;
      onNext();
      return true;
    },
  });
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const orders = useQuery({ queryKey: ["admin", "listing-orders", status, query], queryFn: () => staffOrders(status, query), refetchInterval: 60_000 });
  return (
    <>
      <SearchBar value={search} onChangeText={setSearch} onSubmit={() => setQuery(search.trim())} placeholder="Business, reference or phone" />
      <Choice label="Show" value={status} onChange={setStatus} options={FILTERS} />
      {orders.isLoading ? <Loading /> : orders.error ? <Failed error={orders.error} onRetry={() => void orders.refetch()} /> : (orders.data ?? []).length ? (
        <>
          {(orders.data ?? []).map((order) => (
            <RowLink
              key={order.id}
              title={`${order.business_name} · ${order.reference}`}
              note={[order.plan_name ?? "Custom", `${naira(order.paid_kobo)} / ${naira(order.due_kobo)}`, order.ends_at ? `ends ${watDateTime(order.ends_at)}` : `sent ${watDateTime(order.created_at)}`].join(" · ")}
              right={<Pill label={orderStatusLabel(order.status)} tone={orderStatusTone(order.status) as Tone} />}
              onPress={() => router.push({ pathname: "/admin/listing-review", params: { id: order.business_id } })}
            />
          ))}
          <Button label="Export these orders (CSV)" size="sm" variant="ghost" icon="download-outline" onPress={() => void shareCsv(`listing-orders-${status || "all"}`, orders.data ?? [], ["reference", "business_name", "status", "kind", "plan_name", "due_kobo", "paid_kobo", "created_at", "starts_at", "ends_at", "area"]).catch(() => showToast("The file could not be shared."))} />
        </>
      ) : <Empty icon="file-tray-outline" title="No orders here" />}
    </>
  );
}

function Revenue() {
  const [days, setDays] = useState<"7" | "30" | "90" | "365">("30");
  const range = useMemo(() => {
    const to = new Date(Date.now() + 60_000);
    const from = new Date(to.getTime() - Number(days) * 86_400_000);
    return { from: from.toISOString(), to: to.toISOString() };
  }, [days]);
  const data = useQuery({ queryKey: ["admin", "listing-revenue", days], queryFn: () => staffRevenue(range.from, range.to) });
  const r = data.data;
  const max = Math.max(1, ...(r?.by_day ?? []).map((d) => d.kobo));
  const rows = (r?.rows ?? []).map((row) => ({ ...row, amount: naira(row.amount_kobo), at: watDateTime(row.at) }));
  return (
    <>
      <Choice label="Period" value={days} onChange={setDays} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "365", label: "12 months" }]} />
      {data.isLoading ? <Loading /> : data.error || !r ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : (
        <>
          <View style={styles.stats}>
            <Stat label="Received" value={naira(r.total_kobo)} />
            <Stat label="Payments" value={String(r.payments)} />
            <Stat label="Outstanding" value={naira(r.outstanding_kobo)} />
            <Stat label="Live now" value={String(r.live)} />
          </View>
          <Section title="By day (WAT)">
            <Card>
              {r.by_day.length ? (
                <View style={styles.chart} accessibilityLabel="Revenue by day chart">
                  {r.by_day.map((d) => <View key={d.day} style={[styles.bar, { height: Math.max(4, Math.round((d.kobo / max) * 100)) }]} />)}
                </View>
              ) : <Meta>No payments in this period.</Meta>}
            </Card>
          </Section>
          <Section title="By method">
            <Card>{Object.entries(r.by_method).map(([method, kobo]) => <Meta key={method}>{`${method.replace("_", " ")} · ${naira(kobo)}`}</Meta>)}</Card>
          </Section>
          <Section title="By plan">
            <Card>{Object.entries(r.by_plan).map(([plan, kobo]) => <Meta key={plan}>{`${plan} · ${naira(kobo)}`}</Meta>)}</Card>
          </Section>
          <Actions>
            <Button label="CSV" size="sm" icon="download-outline" variant="secondary" onPress={() => void shareCsv(`listing-revenue-${days}d`, rows, ["receipt", "at", "amount", "amount_kobo", "method", "reference", "order", "business", "plan"]).catch(() => showToast("The file could not be shared."))} />
            <Button label="PDF" size="sm" icon="document-outline" variant="secondary" onPress={() => void sharePdf(`Listing revenue · last ${days} days`, [["Received", naira(r.total_kobo)], ["Payments", String(r.payments)], ["Outstanding", naira(r.outstanding_kobo)], ["Live now", String(r.live)]], rows, [["receipt", "Receipt"], ["at", "Date"], ["business", "Business"], ["order", "Order"], ["plan", "Plan"], ["method", "Method"], ["amount", "Amount"]]).catch(() => showToast("The PDF could not be made."))} />
          </Actions>
        </>
      )}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <AppText variant="caption" tone="muted">{label}</AppText>
      <AppText variant="title">{value}</AppText>
    </View>
  );
}

function PlanManager() {
  const db = supabase();
  const data = useQuery({
    queryKey: ["admin", "listing-catalog"],
    queryFn: async () => {
      const [plans, addons, promos, categories] = await Promise.all([
        staffRows<Plan>(db.from("listing_plans").select("*").order("sort_order").limit(100) as never),
        staffRows<Addon>(db.from("listing_addons").select("*").order("sort_order").limit(100) as never),
        staffRows<Promo>(db.from("listing_promo_codes").select("*").order("created_at", { ascending: false }).limit(100) as never),
        staffRows<{ id: string; label: string }>(db.from("business_categories").select("id,label").eq("is_active", true).order("label").limit(100) as never),
      ]);
      return { plans, addons, promos, categories };
    },
  });
  const [editing, setEditing] = useState<Partial<Plan> | null>(null);
  const [addon, setAddon] = useState<Partial<Addon> | null>(null);
  const [promo, setPromo] = useState<{ code: string; percent: string; amount: string; maxUses: string; ends: string } | null>(null);
  const save = async (kind: "plan" | "addon" | "promo", row: Record<string, unknown>, done: () => void) => {
    try {
      await saveCatalog(kind, row);
      haptic.success();
      showToast("Saved. New orders use it; existing orders keep their price.");
      done();
      await data.refetch();
    } catch (error) {
      showToast(adminErrorText(error));
    }
  };
  if (data.isLoading) return <Loading />;
  if (data.error || !data.data) return <Failed error={data.error} onRetry={() => void data.refetch()} />;
  const { plans, addons, promos, categories } = data.data;
  return (
    <>
      <Section title="Plans" count={plans.length} action={<Button label="Add plan" size="sm" icon="add" onPress={() => setEditing({ name: "", duration_hours: 168, price_kobo: 0, is_active: true, sort_order: 100 })} />}>
        {plans.map((plan) => (
          <RowLink key={plan.id} title={`${plan.name}${plan.is_active ? "" : " (off)"}`} note={[durationLabel(plan.duration_hours), plan.price_kobo ? naira(plan.price_kobo) : "Price not set", plan.badge === "featured" ? "Featured" : plan.badge === "popular" ? "Most popular" : null, plan.town ? `Town: ${plan.town}` : null, plan.category_id ? `Category: ${categories.find((c) => c.id === plan.category_id)?.label ?? "?"}` : null].filter(Boolean).join(" · ")} onPress={() => setEditing(plan)} />
        ))}
      </Section>
      {editing ? <PlanEditor plan={editing} categories={categories} onCancel={() => setEditing(null)} onSave={(row) => save("plan", row, () => setEditing(null))} /> : null}

      <Section title="Add-ons" count={addons.length} action={<Button label="Add" size="sm" icon="add" onPress={() => setAddon({ name: "", price_kobo: 0, is_active: true })} />}>
        {addons.map((a) => <RowLink key={a.id} title={`${a.name}${a.is_active ? "" : " (off)"}`} note={naira(a.price_kobo)} onPress={() => setAddon(a)} />)}
      </Section>
      {addon ? (
        <Card>
          <Field label="Name" value={addon.name ?? ""} onChangeText={(name) => setAddon({ ...addon, name })} maxLength={80} />
          <Field label="Description" value={addon.description ?? ""} onChangeText={(description) => setAddon({ ...addon, description })} maxLength={300} />
          <Field label="Price (₦)" value={String((addon.price_kobo ?? 0) / 100)} onChangeText={(t) => setAddon({ ...addon, price_kobo: parseNaira(t) ?? 0 })} keyboardType="decimal-pad" />
          <ToggleRow label="Offered" value={addon.is_active !== false} onChange={(is_active) => setAddon({ ...addon, is_active })} />
          <Actions>
            <Button label="Save add-on" size="sm" disabled={(addon.name ?? "").trim().length < 2} onPress={() => void save("addon", { ...addon, id: addon.id ?? "" }, () => setAddon(null))} />
            <Button label="Cancel" size="sm" variant="ghost" onPress={() => setAddon(null)} />
          </Actions>
        </Card>
      ) : null}

      <Section title="Promo codes" count={promos.length} action={<Button label="New code" size="sm" icon="add" onPress={() => setPromo({ code: "", percent: "", amount: "", maxUses: "", ends: "" })} />}>
        {promos.map((p) => (
          <Card key={p.id}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <AppText variant="subtitle">{p.code}</AppText>
                <Meta>{[p.percent_off ? `${p.percent_off}% off` : null, p.amount_off_kobo ? `${naira(p.amount_off_kobo)} off` : null, `${p.used_count}${p.max_uses ? `/${p.max_uses}` : ""} used`, p.ends_at ? `ends ${watDateTime(p.ends_at)}` : null].filter(Boolean).join(" · ")}</Meta>
              </View>
              <Button label={p.is_active ? "Turn off" : "Turn on"} size="sm" variant="ghost" onPress={() => void save("promo", { id: p.id, is_active: !p.is_active }, () => undefined)} />
            </View>
          </Card>
        ))}
      </Section>
      {promo ? (
        <Card>
          <Field label="Code" value={promo.code} onChangeText={(code) => setPromo({ ...promo, code: code.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24) })} autoCapitalize="characters" />
          <Field label="Percent off" value={promo.percent} onChangeText={(percent) => setPromo({ ...promo, percent: percent.replace(/\D/g, "").slice(0, 3) })} keyboardType="number-pad" />
          <Field label="Or amount off (₦)" value={promo.amount} onChangeText={(amount) => setPromo({ ...promo, amount })} keyboardType="decimal-pad" />
          <Field label="Max uses (optional)" value={promo.maxUses} onChangeText={(maxUses) => setPromo({ ...promo, maxUses: maxUses.replace(/\D/g, "") })} keyboardType="number-pad" />
          <Field label="Ends (YYYY-MM-DD, optional)" value={promo.ends} onChangeText={(ends) => setPromo({ ...promo, ends })} />
          <Actions>
            <Button label="Create code" size="sm" disabled={promo.code.length < 3 || (!promo.percent && !promo.amount)} onPress={() => void save("promo", {
              code: promo.code,
              percent_off: promo.percent ? String(Math.min(100, Number(promo.percent))) : "",
              amount_off_kobo: promo.amount ? String(parseNaira(promo.amount) ?? "") : "",
              max_uses: promo.maxUses,
              ends_at: /^\d{4}-\d{2}-\d{2}$/.test(promo.ends) ? `${promo.ends}T23:59:00+01:00` : "",
            }, () => setPromo(null))} />
            <Button label="Cancel" size="sm" variant="ghost" onPress={() => setPromo(null)} />
          </Actions>
        </Card>
      ) : null}
    </>
  );
}

function PlanEditor({ plan, categories, onCancel, onSave }: { plan: Partial<Plan>; categories: Array<{ id: string; label: string }>; onCancel: () => void; onSave: (row: Record<string, unknown>) => void }) {
  const [form, setForm] = useState({
    name: plan.name ?? "",
    description: plan.description ?? "",
    hours: String(plan.duration_hours ?? 168),
    price: plan.price_kobo ? String(plan.price_kobo / 100) : "",
    badge: (plan.badge ?? "") as "" | "featured" | "popular",
    town: plan.town ?? "",
    category: plan.category_id ?? "",
    active: plan.is_active !== false,
    sort: String(plan.sort_order ?? 100),
  });
  // Unsaved plan text survives leaving the app; back when this plan is opened again.
  const draft = useFormDraft(`admin-plan:${plan.id ?? "new"}`, form, (saved) => setForm((f) => ({ ...f, ...saved })));
  const hours = Number(form.hours);
  const price = form.price.trim() ? parseNaira(form.price) : 0;
  const problem = form.name.trim().length < 2 ? "Name the plan." : !Number.isInteger(hours) || hours < 24 || hours > 8784 ? "Duration must be 24 hours to 12 months (8,784 hours)." : price === null ? "Enter the price in naira." : null;
  return (
    <Card>
      {draft.restored ? <DraftRestored onDiscard={draft.discard} /> : null}
      <AppText variant="label" tone="accent">{plan.id ? "Edit plan" : "New plan"}</AppText>
      <Field label="Name" value={form.name} onChangeText={(name) => setForm({ ...form, name })} maxLength={80} />
      <Field label="Description" value={form.description} onChangeText={(description) => setForm({ ...form, description })} maxLength={300} />
      <Field label="Duration (hours)" value={form.hours} onChangeText={(h) => setForm({ ...form, hours: h.replace(/\D/g, "") })} keyboardType="number-pad" hint={`${durationLabel(hours)} · 24 = day, 168 = week, 720 = month, 8760 = 12 months`} />
      <Field label="Price (₦)" value={form.price} onChangeText={(p) => setForm({ ...form, price: p })} keyboardType="decimal-pad" />
      <Choice label="Badge" value={form.badge} onChange={(badge) => setForm({ ...form, badge })} options={[{ value: "", label: "None" }, { value: "featured", label: "Featured" }, { value: "popular", label: "Most popular" }]} />
      <Field label="Only for town (optional)" value={form.town} onChangeText={(town) => setForm({ ...form, town })} maxLength={80} placeholder="e.g. Ibeju-Lekki" />
      <Choice label="Only for category" value={form.category} onChange={(category) => setForm({ ...form, category })} options={[{ value: "", label: "All" }, ...categories.map((c) => ({ value: c.id, label: c.label }))]} />
      <Field label="Order" value={form.sort} onChangeText={(sort) => setForm({ ...form, sort: sort.replace(/\D/g, "") })} keyboardType="number-pad" />
      <ToggleRow label="Offered to owners" value={form.active} onChange={(active) => setForm({ ...form, active })} />
      {problem ? <Meta>{problem}</Meta> : <Meta>Changing the price affects new orders only.</Meta>}
      <Actions>
        <Button label="Save plan" size="sm" disabled={Boolean(problem)} onPress={() => { draft.clear(); onSave({ id: plan.id ?? "", name: form.name.trim(), description: form.description.trim(), duration_hours: hours, price_kobo: price ?? 0, badge: form.badge, town: form.town.trim(), category_id: form.category, is_active: form.active, sort_order: Number(form.sort) || 100 }); }} />
        <Button label="Cancel" size="sm" variant="ghost" onPress={() => { draft.clear(); onCancel(); }} />
      </Actions>
    </Card>
  );
}

function Settings() {
  const data = useQuery({ queryKey: ["listings", "settings"], queryFn: fetchListingSettings });
  const [form, setForm] = useState<{ whatsapp: string; bank: string; name: string; number: string; note: string } | null>(null);
  const value = form ?? (data.data ? { whatsapp: data.data.whatsapp, bank: data.data.bank.bank ?? "", name: data.data.bank.account_name ?? "", number: data.data.bank.account_number ?? "", note: data.data.note } : null);
  const [busy, setBusy] = useState(false);
  if (data.isLoading || !value) return data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : <Loading />;
  const save = async () => {
    setBusy(true);
    try {
      await saveSetting("listing.admin_whatsapp", value.whatsapp.replace(/[^\d+]/g, ""));
      await saveSetting("listing.bank", { bank: value.bank.trim(), account_name: value.name.trim(), account_number: value.number.trim() });
      await saveSetting("listing.payment_note", value.note.trim());
      haptic.success();
      showToast("Listing settings saved");
      setForm(null);
      await data.refetch();
    } catch (error) {
      showToast(adminErrorText(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Listing settings" note="Owners see these on the confirmation screen and in My Listings.">
      <Card>
        <Field label="Admin WhatsApp number" value={value.whatsapp} onChangeText={(whatsapp) => setForm({ ...value, whatsapp })} keyboardType="phone-pad" placeholder="2348031234567" hint="International format, digits only. Used for “Chat with Admin on WhatsApp”." />
        <Field label="Bank" value={value.bank} onChangeText={(bank) => setForm({ ...value, bank })} maxLength={80} />
        <Field label="Account name" value={value.name} onChangeText={(name) => setForm({ ...value, name })} maxLength={120} />
        <Field label="Account number" value={value.number} onChangeText={(number) => setForm({ ...value, number: number.replace(/\D/g, "").slice(0, 10) })} keyboardType="number-pad" />
        <Field label="Payment note" value={value.note} onChangeText={(note) => setForm({ ...value, note })} multiline maxLength={500} />
        <Button label="Save settings" icon="save-outline" loading={busy} onPress={() => void save()} />
      </Card>
    </Section>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  rowBetween: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  stats: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  stat: { flexGrow: 1, flexBasis: 140, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  chart: { flexDirection: "row", alignItems: "flex-end", gap: 2, height: 110 },
  bar: { flex: 1, backgroundColor: colors.royalSteel, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
