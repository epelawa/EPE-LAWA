/**
 * Admin mode → Stores. Only admins collect store fees:
 * - Fee and payment options: the monthly store fee, and which ways owners may
 *   pay — Manual payment (bank transfer, on by default), WhatsApp checkout and
 *   email checkout (off until turned on here). Bank details and the admin
 *   WhatsApp number come from Paid listings → Settings.
 * - Payments to confirm: an admin confirms a payment once the money is in;
 *   the store goes live (or gets more months) and the owner is notified.
 * - Stores: suspend or resume a store, or add a free month. To hide a single
 *   product, open the store and use "Hide" on it.
 * Every action is checked again in the database (staff_store_*).
 */
import { useEffect, useState } from "react";
import { useRouter, type Href } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { haptic } from "../../src/lib/haptics";
import { errorMessage } from "../../src/lib/errors";
import { Field } from "../../src/features/admin/form";
import { Actions, AdminGate, AdminScreen, Banner, Card, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section, ToggleRow, when } from "../../src/features/admin/ui";
import { staffDecideFee, staffDeleteStore, staffSaveStoreConfig, staffStoreAction, staffStoreOverview, type StaffStoreOverview } from "../../src/features/stores/api";
import { FEE_METHOD_LABELS, nairaText, parseNaira } from "../../src/features/stores/checkout";

export default function AdminStores() {
  return (
    <AdminGate capability="business.review">
      <StoresDesk />
    </AdminGate>
  );
}

function StoresDesk() {
  const data = useQuery({ queryKey: ["admin", "stores"], queryFn: staffStoreOverview, refetchInterval: 60_000 });
  if (data.isLoading || !data.data) {
    return <AdminScreen title="Stores">{data.error ? <Failed error={data.error} onRetry={() => void data.refetch()} /> : <Loading />}</AdminScreen>;
  }
  const overview = data.data;
  const refetch = async () => { await data.refetch(); };
  return (
    <AdminScreen title="Stores" subtitle={`${overview.stores.filter((s) => s.live).length} live · ${nairaText(overview.revenue_kobo)} this month`} onRefresh={refetch}>
      <PendingPayments overview={overview} onChanged={refetch} />
      <FeeSettings overview={overview} onSaved={refetch} />
      <StoreList overview={overview} onChanged={refetch} />
    </AdminScreen>
  );
}

function PendingPayments({ overview, onChanged }: { overview: StaffStoreOverview; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const decide = async (id: string, confirm: boolean, label: string) => {
    if (!(await confirmDialog({ title: confirm ? "Confirm this payment?" : "Decline this payment?", message: confirm ? `Only confirm once ${label} is in the account. The store goes live straight away.` : "The owner can start a new payment.", confirmLabel: confirm ? "Confirm payment" : "Decline", destructive: !confirm }))) return;
    setBusy(id);
    try {
      await staffDecideFee(id, confirm);
      haptic.success();
      showToast(confirm ? "Payment confirmed. The store is live." : "Payment declined");
      await onChanged();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Section title="Payments to confirm" count={overview.pending.length} note="Check your bank (or the WhatsApp/email chat) before confirming.">
      {!overview.pending.length ? <Empty title="Nothing waiting" note="New store payments appear here." /> : overview.pending.map((p) => (
        <Card key={p.id}>
          <AppText variant="title">{p.business}</AppText>
          <Meta>{p.reference} · {nairaText(p.amount_kobo)} for {p.months} month{p.months === 1 ? "" : "s"} · {FEE_METHOD_LABELS[p.method]?.title ?? p.method} · {when(p.created_at)}</Meta>
          {p.payer_reference ? <AppText variant="body">Transfer reference: {p.payer_reference}</AppText> : <Meta>No transfer reference sent yet.</Meta>}
          <Actions>
            <Button label="Confirm payment" size="sm" icon="checkmark-circle-outline" loading={busy === p.id} onPress={() => void decide(p.id, true, nairaText(p.amount_kobo))} />
            <Button label="Decline" size="sm" variant="secondary" icon="close-outline" disabled={busy === p.id} onPress={() => void decide(p.id, false, "")} />
          </Actions>
        </Card>
      ))}
    </Section>
  );
}

function FeeSettings({ overview, onSaved }: { overview: StaffStoreOverview; onSaved: () => Promise<void> }) {
  const router = useRouter();
  const c = overview.config;
  const [fee, setFee] = useState(String(c.fee_kobo / 100));
  const [manual, setManual] = useState(c.manual);
  const [whatsapp, setWhatsapp] = useState(c.whatsapp);
  const [email, setEmail] = useState(c.email);
  const [adminEmail, setAdminEmail] = useState(c.admin_email === "hello@epelawa.com" ? "" : c.admin_email);
  const [note, setNote] = useState(c.note);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setFee(String(c.fee_kobo / 100)); setManual(c.manual); setWhatsapp(c.whatsapp); setEmail(c.email);
    setAdminEmail(c.admin_email === "hello@epelawa.com" ? "" : c.admin_email); setNote(c.note);
  }, [c.fee_kobo, c.manual, c.whatsapp, c.email, c.admin_email, c.note]);
  const feeKobo = parseNaira(fee);
  const bankMissing = !c.bank_details || !(c.bank_details as { account_number?: string }).account_number;
  const save = async () => {
    if (feeKobo === null || feeKobo > 100_000_000) { showToast("Enter a fee between ₦0 and ₦1,000,000."); return; }
    if (!manual && !whatsapp && !email) { showToast("Keep at least one payment option on."); return; }
    setBusy(true);
    try {
      await staffSaveStoreConfig(feeKobo, manual, whatsapp, email, adminEmail.trim(), note);
      haptic.success();
      showToast("Store settings saved. New payments use them.");
      await onSaved();
    } catch (error) {
      showToast(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Section title="Fee and payment options" note="Changes apply to new payments only. Owners always pay the EPE LAWA admins; shoppers pay sellers directly.">
      <Card>
        <Field label="Monthly store fee (₦)" value={fee} onChangeText={(v) => setFee(v.replace(/[^\d.,]/g, ""))} keyboardType="decimal-pad" hint={feeKobo !== null ? `${nairaText(feeKobo)} a month` : "Enter a number"} />
        <ToggleRow label={FEE_METHOD_LABELS.manual.title} note="Bank transfer to the account in Paid listings → Settings. On by default." value={manual} onChange={setManual} />
        <ToggleRow label={FEE_METHOD_LABELS.whatsapp.title} note="Owners send their order to the admin WhatsApp number and pay as you direct." value={whatsapp} onChange={setWhatsapp} />
        <ToggleRow label={FEE_METHOD_LABELS.email.title} note="Owners email their order to the address below and pay as you direct." value={email} onChange={setEmail} />
        <Field label="Admin email for email checkout" value={adminEmail} onChangeText={setAdminEmail} keyboardType="email-address" autoCapitalize="none" placeholder="hello@epelawa.com" hint="Empty uses hello@epelawa.com." />
        <Field label="Note for owners (optional)" value={note} onChangeText={setNote} maxLength={500} multiline placeholder="For example: payments are confirmed within 24 hours." />
        {manual && bankMissing ? <Banner tone="warning" text="Bank details are not set yet, so owners are asked to message you for them. Add them in Paid listings → Settings." /> : null}
        {whatsapp && !c.admin_whatsapp ? <Banner tone="warning" text="Set the admin WhatsApp number in Paid listings → Settings before turning on WhatsApp checkout." /> : null}
        <Actions>
          <Button label="Save" icon="save-outline" loading={busy} onPress={() => void save()} />
          <Button label="Bank and WhatsApp settings" size="sm" variant="ghost" icon="settings-outline" onPress={() => router.push("/admin/listings" as Href)} />
        </Actions>
      </Card>
    </Section>
  );
}

function StoreList({ overview, onChanged }: { overview: StaffStoreOverview; onChanged: () => Promise<void> }) {
  const router = useRouter();
  const act = async (businessId: string, action: "suspend" | "resume" | "add_month", reason: string | null) => {
    try {
      await staffStoreAction(businessId, action, reason);
      haptic.success();
      showToast(action === "suspend" ? "Store suspended" : action === "resume" ? "Store resumed" : "One month added");
      await onChanged();
    } catch (error) {
      showToast(errorMessage(error));
    }
  };
  // Full delete: store page, products and unpaid fee orders. A second confirm because it can't be undone.
  const remove = async (businessId: string, name: string, reason: string) => {
    if (!(await confirmDialog({ title: `Delete ${name}'s store?`, message: "The store page, all its products and any unpaid fee order are removed for good. Paid fee records and the business listing stay.", confirmLabel: "Delete store", destructive: true }))) return;
    try {
      await staffDeleteStore(businessId, reason);
      haptic.success();
      showToast("Store deleted");
      await onChanged();
    } catch (error) {
      showToast(errorMessage(error));
    }
  };
  return (
    <Section title="Stores" count={overview.stores.length}>
      {!overview.stores.length ? <Empty icon="storefront-outline" title="No stores yet" note="Owners open stores from Your store." /> : overview.stores.map((s) => (
        <Card key={s.business_id}>
          <AppText variant="title">{s.name}</AppText>
          <Actions>
            <Pill label={s.status === "suspended" ? "Suspended" : s.live ? "Live" : s.status === "paused" ? "Paused" : "Not paid"} tone={s.status === "suspended" ? "danger" : s.live ? "success" : "warning"} />
            <Pill label={`${s.products} products`} />
            {s.hidden ? <Pill label={`${s.hidden} hidden`} tone="danger" /> : null}
          </Actions>
          <Meta>{s.paid_until ? `Paid until ${when(s.paid_until)}` : "Never paid"}{s.suspended_reason ? ` · Reason: ${s.suspended_reason}` : ""}</Meta>
          <Actions>
            <Button label="Open store" size="sm" variant="secondary" icon="eye-outline" onPress={() => router.push(`/stores/${s.slug}` as Href)} />
            {s.status === "suspended" ? (
              <Button label="Resume" size="sm" variant="secondary" icon="play-outline" onPress={() => void act(s.business_id, "resume", null)} />
            ) : (
              <Button label="Add a free month" size="sm" variant="ghost" icon="gift-outline" onPress={() => void confirmDialog({ title: "Add a free month?", message: `${s.name} stays live one month longer at no charge.`, confirmLabel: "Add month" }).then((ok) => { if (ok) void act(s.business_id, "add_month", null); })} />
            )}
          </Actions>
          {s.status !== "suspended" ? (
            <ReasonAction label="Suspend store" maxLength={300} placeholder="Why (the owner sees this)" confirmLabel="Suspend" variant="danger" icon="pause-circle-outline" onSubmit={(reason) => act(s.business_id, "suspend", reason)} />
          ) : null}
          <ReasonAction label="Delete store" maxLength={300} placeholder="Why it is being deleted (audit log)" confirmLabel="Delete store" variant="danger" icon="trash-outline" onSubmit={(reason) => remove(s.business_id, s.name, reason)} />
        </Card>
      ))}
    </Section>
  );
}

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
