/**
 * Admin mode → Listing review (?id=<business>). Owner first (name, photo,
 * phone, email, account date, previous listings, verification), WhatsApp the
 * owner, then the full listing (map pin, gallery with per-photo decisions,
 * hours, links, submission date, plan and price), the pricing panel, payments
 * (manual with proof, part payments, receipts), timing (pause / extend /
 * shorten), admin notes and the audit trail.
 *
 * Approve stays disabled until the owner details were opened AND the order is
 * Paid; a Super admin may override with a reason (kept in the audit log). The
 * database enforces the same gate (staff_listing_review).
 */
import { useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../src/theme";
import { AppText } from "../../src/components/ui/text";
import { Button } from "../../src/components/ui/button";
import { Avatar } from "../../src/components/ui/avatar";
import { confirmDialog, showToast } from "../../src/components/ui/dialog";
import { publicMediaUrl } from "../../src/lib/media";
import { haptic } from "../../src/lib/haptics";
import { adminErrorText } from "../../src/features/admin/api";
import { can, useAdminMode } from "../../src/features/admin/mode";
import { Actions, AdminGate, AdminScreen, Banner, Card, Empty, Failed, Loading, Meta, Pill, ReasonAction, Section, when, type Tone } from "../../src/features/admin/ui";
import { Choice, Field } from "../../src/features/admin/form";
import { pickPhoto } from "../../src/features/admin/web";
import { PhotoViewer } from "../../src/features/listings/gallery";
import {
  activateOrder, adjustOrder, dueKobo, markOwnerViewed, recordPayment, reviewBundle, reviewDecision, setPhoto, storeStaffImage, updateOrder,
  type ReviewBundle,
} from "../../src/features/listings/api";
import { adminWhatsAppMessage, countdown, durationLabel, naira, orderStatusLabel, orderStatusTone, parseNaira, waLink, watDateTime, watInputToIso } from "../../src/features/listings/format";
import { useServerNow } from "../../src/features/listings/order-card";

const UUID = /^[0-9a-f-]{36}$/i;
const METHODS = [
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "cash", label: "Cash" },
  { value: "pos", label: "POS" },
  { value: "paystack", label: "Paystack" },
  { value: "flutterwave", label: "Flutterwave" },
  { value: "other", label: "Other" },
] as const;

export default function ListingReviewScreen() {
  return (
    <AdminGate capability="business.review">
      <Review />
    </AdminGate>
  );
}

function Review() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === "string" && UUID.test(params.id) ? params.id : null;
  const client = useQueryClient();
  const data = useQuery({ queryKey: ["admin", "listing-review", id], queryFn: () => reviewBundle(id!), enabled: Boolean(id) });
  const refresh = async () => {
    await data.refetch();
    void client.invalidateQueries({ queryKey: ["admin", "biz-listings"] });
    void client.invalidateQueries({ queryKey: ["admin", "listing-orders"] });
  };
  if (!id) return <AdminScreen title="Listing review"><Empty icon="help-outline" title="No listing chosen" /></AdminScreen>;
  if (data.isLoading) return <AdminScreen title="Listing review"><Loading /></AdminScreen>;
  if (data.error || !data.data) return <AdminScreen title="Listing review"><Failed error={data.error} onRetry={() => void data.refetch()} /></AdminScreen>;
  return <ReviewBody bundle={data.data} refresh={refresh} />;
}

function ReviewBody({ bundle, refresh }: { bundle: ReviewBundle; refresh: () => Promise<void> }) {
  const router = useRouter();
  const capabilities = useAdminMode((s) => s.capabilities);
  const superAdmin = can(capabilities, "admin.access");
  const b = bundle.business;
  const owner = bundle.owner;
  const order = bundle.order;
  const now = useServerNow();
  const [ownerOpen, setOwnerOpen] = useState(Boolean(order?.owner_viewed_at));
  const [viewer, setViewer] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const viewed = Boolean(order?.owner_viewed_at);
  const due = order ? dueKobo(order) : 0;
  const paid = Boolean(order && (["paid", "scheduled", "live", "expiring_soon"].includes(order.status) || (order.agreed_price_kobo !== null && order.amount_paid_kobo >= due)));
  const canApprove = Boolean(order) && viewed && paid;
  const pending = b.status === "submitted" || b.status === "reviewing" || b.status === "rejected";

  const act = async (tag: string, work: () => Promise<unknown>, success: string) => {
    setBusy(tag);
    try {
      await work();
      haptic.success();
      showToast(success, { icon: "checkmark-circle" });
      await refresh();
    } catch (error) {
      haptic.error();
      showToast(adminErrorText(error), { icon: "alert-circle-outline", durationMs: 5000 });
    } finally {
      setBusy(null);
    }
  };

  const openOwner = async () => {
    setOwnerOpen(true);
    if (!viewed && order) await act("viewed", () => markOwnerViewed(b.id), "Owner details checked");
  };

  const ownerWa = waLink(owner.phone ?? b.whatsapp ?? b.phone, adminWhatsAppMessage(owner.name, b.name));
  const photos = bundle.photos.map((photo) => ({ ...photo, url: publicMediaUrl(photo.image_key) })).filter((photo): photo is typeof photo & { url: string } => Boolean(photo.url));
  const pin = typeof b.latitude === "number" && typeof b.longitude === "number" ? { lat: b.latitude, lng: b.longitude } : null;
  const hours = b.hours && typeof b.hours === "object" ? Object.entries(b.hours) : [];

  return (
    <AdminScreen title={b.name} subtitle={`${b.category ?? "Business"} · sent ${watDateTime(b.created_at)}`} onRefresh={refresh}>
      <View style={styles.pills}>
        <Pill label={b.status === "published" ? "Published" : b.status === "rejected" ? "Sent back" : b.status === "reviewing" ? "Reviewing" : "New"} tone={b.status === "published" ? "success" : b.status === "rejected" ? "danger" : "warning"} />
        {order ? <Pill label={orderStatusLabel(order.status)} tone={orderStatusTone(order.status) as Tone} /> : <Pill label="No plan order" tone="neutral" />}
        {b.verified ? <Pill label="Verified" tone="info" icon="checkmark-circle" /> : null}
      </View>

      {bundle.duplicates.length ? (
        <Banner tone="warning" text={`Possible duplicate: ${bundle.duplicates.map((d) => `${d.name} (${d.match === "phone" ? "same phone" : "same name"}, ${d.status})`).join("; ")}`} />
      ) : null}

      <Section title="1. Owner" note="Open the owner details before approving.">
        <Card>
          {!ownerOpen ? (
            <Button label="Show owner details" icon="person-circle-outline" loading={busy === "viewed"} onPress={() => void openOwner()} fullWidth />
          ) : (
            <>
              <View style={styles.ownerRow}>
                <Avatar name={owner.name} uri={owner.avatar_key ? publicMediaUrl(owner.avatar_key) : null} size={56} />
                <View style={styles.flex}>
                  <AppText variant="title">{owner.name ?? "No name given"}</AppText>
                  <AppText variant="caption" tone="muted">{owner.guest ? "Guest (no account)" : owner.handle ? `@${owner.handle}` : "Member"}</AppText>
                </View>
                {viewed ? <Pill label="Checked" tone="success" icon="eye-outline" /> : null}
              </View>
              <Info icon="call-outline" label="Phone" value={owner.phone} onPress={owner.phone ? () => void Linking.openURL(`tel:${owner.phone}`) : undefined} />
              <Info icon="mail-outline" label="Email" value={owner.email} onPress={owner.email ? () => void Linking.openURL(`mailto:${owner.email}`) : undefined} />
              <Info icon="calendar-outline" label="Account created" value={owner.created_at ? watDateTime(owner.created_at) : owner.guest ? "No account" : null} />
              <Info icon="albums-outline" label="Previous listings" value={String(owner.previous_listings ?? 0)} />
              <Info icon="shield-checkmark-outline" label="Verification" value={owner.guest ? "Not verified (guest)" : [owner.email_verified ? "Email confirmed" : "Email not confirmed", owner.profile_verified ? "Verified member" : null].filter(Boolean).join(" · ")} />
              {owner.banned ? <Banner tone="danger" text="This member is currently banned." /> : null}
              {ownerWa ? <Button label="WhatsApp the owner" icon="logo-whatsapp" onPress={() => void Linking.openURL(ownerWa).catch(() => showToast("WhatsApp isn’t installed."))} fullWidth /> : <Meta>No phone number to WhatsApp.</Meta>}
            </>
          )}
        </Card>
      </Section>

      <Section title="2. Listing">
        <Card>
          {b.description ? <AppText variant="body">{b.description}</AppText> : <Meta>No description.</Meta>}
          <Info icon="location-outline" label="Address" value={[b.address, b.area].filter(Boolean).join(", ") || null} />
          <Info icon="flag-outline" label="Landmark" value={b.landmark} />
          <Info icon="pin-outline" label="Map pin" value={pin ? `${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}` : "Not set"} onPress={pin ? () => void Linking.openURL(`https://www.openstreetmap.org/?mlat=${pin.lat}&mlon=${pin.lng}#map=18/${pin.lat}/${pin.lng}`) : undefined} />
          <Info icon="call-outline" label="Business phone" value={b.phone} />
          <Info icon="logo-whatsapp" label="WhatsApp" value={b.whatsapp} />
          <Info icon="mail-outline" label="Email" value={b.email} />
          <Info icon="globe-outline" label="Website" value={b.website} onPress={b.website ? () => void Linking.openURL(b.website!) : undefined} />
          <Info icon="time-outline" label="Submitted" value={watDateTime(b.created_at)} />
          {hours.length ? (
            <View style={styles.hours}>
              {hours.map(([day, range]) => <AppText key={day} variant="caption">{`${day.slice(0, 3)} ${range}`}</AppText>)}
            </View>
          ) : <Meta>No opening hours.</Meta>}
          <Button label="Edit listing details" size="sm" variant="ghost" icon="create-outline" onPress={() => router.push({ pathname: "/admin/business", params: { id: b.id, edit: "1" } })} />
        </Card>
      </Section>

      <Section title="3. Photos" count={photos.length} note="Approve or reject each photo. Approved photos can still be deleted.">
        {photos.length ? photos.map((photo, index) => (
          <Card key={photo.id} tone={photo.status === "rejected" ? "danger" : undefined}>
            <View style={styles.photoRow}>
              <Pressable onPress={() => setViewer(index)} accessibilityRole="imagebutton" accessibilityLabel={`Open photo ${index + 1}`}>
                <Image source={{ uri: photo.url }} style={styles.photo} contentFit="cover" />
              </Pressable>
              <View style={styles.flex}>
                <View style={styles.pills}>
                  <Pill label={photo.status === "approved" ? "Approved" : photo.status === "rejected" ? "Rejected" : "Pending"} tone={photo.status === "approved" ? "success" : photo.status === "rejected" ? "danger" : "warning"} />
                  {photo.is_cover ? <Pill label="Cover" tone="info" icon="star" /> : null}
                  {photo.reports ? <Pill label={`${photo.reports} report(s)`} tone="danger" icon="flag" /> : null}
                </View>
                <Actions>
                  {photo.status !== "approved" ? <Button label="Approve" size="sm" icon="checkmark" disabled={Boolean(busy)} onPress={() => void act(`p${photo.id}`, () => setPhoto(photo.id, "approve"), "Photo approved")} /> : null}
                  {photo.status !== "rejected" ? <Button label="Reject" size="sm" variant="secondary" icon="close" disabled={Boolean(busy)} onPress={() => void act(`p${photo.id}`, () => setPhoto(photo.id, "reject"), "Photo rejected")} /> : null}
                  {!photo.is_cover && photo.status !== "rejected" ? <Button label="Cover" size="sm" variant="ghost" icon="star-outline" disabled={Boolean(busy)} onPress={() => void act(`p${photo.id}`, () => setPhoto(photo.id, "cover"), "Cover changed")} /> : null}
                  <Button label="Delete" size="sm" variant="danger" icon="trash-outline" disabled={Boolean(busy)} onPress={() => void confirmDialog({ title: "Delete this photo?", message: "It is removed from the listing for good.", confirmLabel: "Delete", destructive: true }).then((ok) => { if (ok) void act(`p${photo.id}`, () => setPhoto(photo.id, "delete"), "Photo deleted"); })} />
                </Actions>
              </View>
            </View>
          </Card>
        )) : <Empty icon="images-outline" title="No photos were sent" />}
      </Section>
      <PhotoViewer photos={photos.map((photo) => ({ id: null, url: photo.url, alt: photo.alt }))} start={viewer} onClose={() => setViewer(null)} canReport={false} />

      {order ? <PricingPanel bundle={bundle} busy={busy} act={act} now={now} refresh={refresh} /> : (
        <Section title="4. Plan and payment"><Card><Meta>This listing was sent before plans existed (or without one). It can be approved after the owner check by a Super admin override.</Meta></Card></Section>
      )}

      {pending ? (
        <Section title="Decision">
          <Card>
            {!canApprove ? (
              <Meta>{!order ? "No plan order." : !viewed ? "Locked: open the owner details first." : "Locked: payment is not Paid yet."}</Meta>
            ) : null}
            <Button label="Approve and publish" icon="checkmark-circle-outline" disabled={!canApprove || Boolean(busy)} loading={busy === "approve"} fullWidth onPress={() => void confirmDialog({ title: `Publish ${b.name}?`, message: order?.start_mode === "scheduled" ? `It goes live at ${watDateTime(order.requested_start_at)}.` : "The listing goes live now and its clock starts.", confirmLabel: "Approve" }).then((ok) => { if (ok) void act("approve", () => reviewDecision(b.id, "approve", "", null), "Listing approved"); })} />
            {!canApprove && superAdmin ? (
              <ReasonAction label="Super admin override" icon="key-outline" variant="secondary" placeholder="Paid in cash at the office; owner known to us" onSubmit={async (reason) => {
                await reviewDecision(b.id, "approve", "", reason);
                haptic.success();
                showToast("Approved with override (recorded in the audit log)");
                await refresh();
              }} />
            ) : null}
            <Actions>
              <ReasonAction label="Request changes" icon="create-outline" placeholder="Please add a clear shop-front photo" onSubmit={async (note) => { await reviewDecision(b.id, "changes", note, null); showToast("Sent back to the owner"); await refresh(); }} />
              <ReasonAction label="Reject" icon="close-circle-outline" variant="danger" placeholder="Not a business in Epe Division" onSubmit={async (note) => { await reviewDecision(b.id, "reject", note, null); showToast("Listing rejected"); await refresh(); }} />
            </Actions>
          </Card>
        </Section>
      ) : null}

      <Section title="Audit trail" count={bundle.events.length}>
        {bundle.events.length ? (
          <Card>
            {bundle.events.map((event, index) => (
              <View key={`${event.at}-${index}`} style={styles.event}>
                <AppText variant="small" style={styles.bold}>{`${event.kind.replaceAll("_", " ")}${event.to ? ` → ${orderStatusLabel(event.to)}` : ""}`}</AppText>
                <AppText variant="caption" tone="muted">{[watDateTime(event.at), event.actor ?? "system"].join(" · ")}</AppText>
                {event.note ? <AppText variant="caption">{event.note}</AppText> : null}
              </View>
            ))}
          </Card>
        ) : <Meta>No changes recorded yet.</Meta>}
        {bundle.orders.length > 1 ? (
          <Card>
            <AppText variant="label" tone="accent">All orders for this listing</AppText>
            {bundle.orders.map((o) => <AppText key={o.id} variant="caption">{`${o.reference} · ${o.kind} · ${orderStatusLabel(o.status)} · ${naira(o.paid_kobo)}/${naira(o.due_kobo)} · ${when(o.created_at)}`}</AppText>)}
          </Card>
        ) : null}
      </Section>
    </AdminScreen>
  );
}

function PricingPanel({ bundle, busy, act, now, refresh }: { bundle: ReviewBundle; busy: string | null; act: (tag: string, work: () => Promise<unknown>, success: string) => Promise<void>; now: number; refresh: () => Promise<void> }) {
  const order = bundle.order!;
  const b = bundle.business;
  const due = dueKobo(order);
  const [agreed, setAgreed] = useState(order.agreed_price_kobo !== null ? String(order.agreed_price_kobo / 100) : "");
  const [discount, setDiscount] = useState(order.discount_kobo ? String(order.discount_kobo / 100) : "");
  const [notes, setNotes] = useState(order.admin_notes ?? "");
  const [hours, setHours] = useState(String(order.duration_hours ?? ""));
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<(typeof METHODS)[number]["value"]>("bank_transfer");
  const [reference, setReference] = useState("");
  const [payNote, setPayNote] = useState("");
  const [proof, setProof] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [adjustHours, setAdjustHours] = useState("24");
  const owing = Math.max(0, due - order.amount_paid_kobo);
  const live = order.status === "live" || order.status === "expiring_soon";

  const savePricing = () => {
    const agreedKobo = agreed.trim() ? parseNaira(agreed) : null;
    const discountKobo = discount.trim() ? parseNaira(discount) : 0;
    const durationHours = Number(hours);
    if ((agreed.trim() && agreedKobo === null) || discountKobo === null) return showToast("Enter amounts in naira, like 15000.");
    if (!Number.isInteger(durationHours) || durationHours < 1) return showToast("Enter the duration in whole hours (24 = one day).");
    const start = startDate.trim() ? watInputToIso(startDate, startTime) : undefined;
    if (startDate.trim() && !start) return showToast("Start date must be YYYY-MM-DD and time HH:MM (WAT).");
    void act("pricing", () => updateOrder(order.id, { agreed_price_kobo: agreedKobo ?? "", discount_kobo: discountKobo, admin_notes: notes, duration_hours: durationHours, ...(start ? { requested_start_at: start } : {}) }, "Pricing panel"), "Pricing saved");
  };

  const requestPayment = () => {
    const message = `Hello ${bundle.owner.name ?? "there"}, this is Epe Lawa admin. To publish "${b.name}" (ref ${order.reference}) please pay ${naira(owing)}. Use ${order.reference} as the narration and send the receipt here. Thank you.`;
    const link = waLink(bundle.owner.phone ?? b.whatsapp ?? b.phone, message);
    void act("request", () => updateOrder(order.id, { status: "awaiting_payment" }, "Payment requested"), "Marked Awaiting payment").then(() => {
      if (link) void Linking.openURL(link).catch(() => undefined);
    });
  };

  const savePayment = async () => {
    const kobo = parseNaira(amount);
    if (!kobo) return showToast("Enter the amount received in naira.");
    await act("payment", async () => {
      const proofKey = proof ? await storeStaffImage(proof, "payments", order.reference) : null;
      const result = await recordPayment(order.id, kobo, method, reference.trim(), proofKey, payNote.trim());
      setAmount(""); setReference(""); setPayNote(""); setProof(null);
      return result;
    }, "Payment recorded and receipt created");
  };

  return (
    <>
      <Section title="4. Plan and price" note="Prices are frozen when the order is made; plan price changes never touch this order.">
        <Card>
          <Info icon="pricetag-outline" label="Reference" value={order.reference} />
          <Info icon="layers-outline" label="Plan" value={order.plan_snapshot?.name ? `${order.plan_snapshot.name} · ${durationLabel(order.duration_hours)}` : `Custom${order.duration_hours ? ` · ${durationLabel(order.duration_hours)}` : ""}`} />
          {order.custom_request ? <Info icon="chatbubble-ellipses-outline" label="Owner asked" value={order.custom_request} /> : null}
          {order.addons?.length ? <Info icon="add-circle-outline" label="Add-ons" value={order.addons.map((a) => `${a.name} (${naira(a.price_kobo)})`).join(", ")} /> : null}
          <Info icon="cash-outline" label="List price" value={naira(order.list_price_kobo)} />
          {order.promo_code ? <Info icon="ticket-outline" label="Promo" value={order.promo_code} /> : null}
          <Info icon="checkmark-done-outline" label="Agreed price" value={order.agreed_price_kobo !== null ? naira(order.agreed_price_kobo) : "Not set"} />
          <Info icon="wallet-outline" label="Paid" value={`${naira(order.amount_paid_kobo)} of ${naira(due)}${owing ? ` · ${naira(owing)} left` : ""}`} />
          <Info icon="play-outline" label="Start" value={order.starts_at ? watDateTime(order.starts_at) : order.start_mode === "scheduled" ? `Requested ${watDateTime(order.requested_start_at)}` : "On approval"} />
          {order.ends_at ? <Info icon="stop-outline" label="Ends" value={`${watDateTime(order.ends_at)}${live ? ` · ${countdown(order.ends_at, now)}` : ""}`} /> : null}
        </Card>
      </Section>
      <Section title="Pricing panel">
        <Card>
          <Field label="Agreed price (₦)" value={agreed} onChangeText={setAgreed} keyboardType="decimal-pad" placeholder={String(Math.max(0, order.list_price_kobo - order.discount_kobo) / 100)} />
          <Field label="Discount (₦)" value={discount} onChangeText={setDiscount} keyboardType="decimal-pad" placeholder="0" />
          <Field label="Duration (hours)" value={hours} onChangeText={setHours} keyboardType="number-pad" hint="24 = 1 day, 168 = 1 week, 720 = 1 month" />
          <View style={styles.row}>
            <View style={styles.flex}><Field label="New start date (optional)" value={startDate} onChangeText={setStartDate} placeholder="YYYY-MM-DD" /></View>
            <View style={styles.time}><Field label="Time (WAT)" value={startTime} onChangeText={setStartTime} placeholder="09:00" /></View>
          </View>
          <Field label="Admin notes (staff only)" value={notes} onChangeText={setNotes} multiline maxLength={4000} />
          <Actions>
            <Button label="Save" size="sm" icon="save-outline" loading={busy === "pricing"} disabled={Boolean(busy)} onPress={savePricing} />
            {order.status === "submitted" ? <Button label="In discussion" size="sm" variant="secondary" disabled={Boolean(busy)} onPress={() => void act("status", () => updateOrder(order.id, { status: "in_discussion" }, null), "Marked In discussion")} /> : null}
            {owing > 0 && !live ? <Button label="Request payment" size="sm" variant="secondary" icon="logo-whatsapp" loading={busy === "request"} disabled={Boolean(busy)} onPress={requestPayment} /> : null}
          </Actions>
        </Card>
      </Section>
      <Section title="Record a payment" note="Part payments add up; the order turns Paid when the full amount is in. Each payment gets a receipt number.">
        <Card>
          <Field label="Amount received (₦)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder={owing ? String(owing / 100) : "0"} />
          <Choice label="Method" value={method} onChange={setMethod} options={METHODS} />
          <Field label="Transaction reference" value={reference} onChangeText={setReference} maxLength={120} />
          <Field label="Note" value={payNote} onChangeText={setPayNote} maxLength={500} />
          <View style={styles.row}>
            {proof ? <Image source={{ uri: proof.uri }} style={styles.proof} contentFit="cover" /> : null}
            <Button label={proof ? "Change proof" : "Attach proof (photo)"} size="sm" variant="ghost" icon="attach-outline" onPress={() => void pickPhoto().then((p) => p && setProof(p)).catch((e: unknown) => showToast(adminErrorText(e)))} />
          </View>
          <Button label="Record payment" icon="wallet-outline" loading={busy === "payment"} disabled={Boolean(busy)} onPress={() => void savePayment()} />
          {bundle.payments.map((payment) => (
            <View key={payment.id} style={styles.event}>
              <AppText variant="small" style={styles.bold}>{`${payment.receipt_no} · ${naira(payment.amount_kobo)} · ${METHODS.find((m) => m.value === payment.method)?.label ?? payment.method}`}</AppText>
              <AppText variant="caption" tone="muted">{[watDateTime(payment.created_at), payment.reference, payment.note].filter(Boolean).join(" · ")}</AppText>
              {payment.proof_key ? <AppText variant="caption" tone="accent" onPress={() => { const url = publicMediaUrl(payment.proof_key); if (url) void Linking.openURL(url); }}>View proof</AppText> : null}
            </View>
          ))}
        </Card>
      </Section>
      {live || order.status === "paused" || order.status === "scheduled" ? (
        <Section title="Timing" note="Every change is saved in the audit trail with your reason.">
          <Card>
            <Field label="Hours" value={adjustHours} onChangeText={setAdjustHours} keyboardType="number-pad" hint="For extend / shorten" />
            <Actions>
              {live ? <ReasonAction label="Pause" icon="pause" placeholder="Owner asked to pause during renovation" onSubmit={async (reason) => { await adjustOrder(order.id, "pause", 0, reason); showToast("Paused; remaining time kept"); await refresh(); }} /> : null}
              {order.status === "paused" ? <ReasonAction label="Resume" icon="play" placeholder="Renovation finished" onSubmit={async (reason) => { await adjustOrder(order.id, "resume", 0, reason); showToast("Resumed"); await refresh(); }} /> : null}
              <ReasonAction label="Extend" icon="add" placeholder="Goodwill for downtime" onSubmit={async (reason) => { await adjustOrder(order.id, "extend", Math.max(1, Number(adjustHours) || 0), reason); showToast("Extended"); await refresh(); }} />
              <ReasonAction label="Shorten" icon="remove" variant="danger" placeholder="Refund agreed" onSubmit={async (reason) => { await adjustOrder(order.id, "shorten", Math.max(1, Number(adjustHours) || 0), reason); showToast("Shortened"); await refresh(); }} />
              {order.status === "scheduled" ? <ReasonAction label="Go live now" icon="flash-outline" placeholder="Owner asked to start today" onSubmit={async (reason) => { await activateOrder(order.id, reason); showToast("Live now"); await refresh(); }} /> : null}
            </Actions>
          </Card>
        </Section>
      ) : null}
    </>
  );
}

function Info({ icon, label, value, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string | null | undefined; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={styles.info} accessibilityRole={onPress ? "button" : undefined}>
      <Ionicons name={icon} size={16} color={colors.royalSteel} />
      <AppText variant="caption" tone="muted" style={styles.infoLabel}>{label}</AppText>
      <AppText variant="small" style={[styles.flex, onPress ? styles.link : null]} selectable>{value || "—"}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  pills: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  ownerRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  info: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, minHeight: 28 },
  infoLabel: { width: 110 },
  link: { color: colors.royalSteel },
  hours: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  photoRow: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  photo: { width: 96, height: 96, borderRadius: radius.md, backgroundColor: colors.mist },
  proof: { width: 56, height: 56, borderRadius: radius.sm },
  row: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  time: { width: 110 },
  event: { gap: 2, paddingVertical: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../src/components/ui/route-error";
