/**
 * The listing order, as the owner sees it: reference, plan, price, start, the
 * status flow (Submitted → In discussion → Awaiting payment → Paid → Approved
 * (Live) → Expiring soon → Expired), a live countdown on the server's WAT
 * clock, and "Chat with Admin on WhatsApp" (number from Admin Settings).
 */
import { useEffect, useState } from "react";
import { Linking, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { showToast } from "../../components/ui/dialog";
import { fetchClockSkew, fetchListingSettings } from "./api";
import { countdown, durationLabel, naira, orderStatusLabel, orderStatusTone, ownerWhatsAppMessage, STATUS_FLOW, waLink, watDateTime, type OrderSummary } from "./format";
import { AGREED_WITH_ADMIN, useListingPrices } from "./store-policy";

const TONE = { neutral: colors.inkMuted, info: colors.royalSteel, success: colors.success, warning: colors.warning, danger: colors.danger } as const;

/** Re-renders every 30 s with the server-corrected time. */
export function useServerNow(): number {
  const skew = useQuery({ queryKey: ["listings", "clock"], queryFn: fetchClockSkew, staleTime: 10 * 60_000 });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now + (skew.data ?? 0);
}

export function useListingSettings() {
  return useQuery({ queryKey: ["listings", "settings"], queryFn: fetchListingSettings, staleTime: 10 * 60_000 });
}

export function StatusFlow({ status }: { status: string }) {
  const reached = STATUS_FLOW.indexOf((status === "scheduled" ? "paid" : status) as (typeof STATUS_FLOW)[number]);
  const outside = reached < 0;
  return (
    <View style={styles.flow} accessibilityLabel={`Status: ${orderStatusLabel(status)}`}>
      {outside ? (
        <View style={[styles.outside, { borderColor: TONE[orderStatusTone(status)] }]}>
          <AppText variant="small" style={{ color: TONE[orderStatusTone(status)], fontWeight: "700" }}>{orderStatusLabel(status)}</AppText>
        </View>
      ) : null}
      {STATUS_FLOW.map((step, index) => {
        const done = !outside && index <= reached;
        const current = !outside && index === reached;
        return (
          <View key={step} style={styles.step}>
            <View style={[styles.dot, done && styles.dotDone, current && styles.dotCurrent]}>
              {done ? <Ionicons name="checkmark" size={10} color={colors.white} /> : null}
            </View>
            <AppText variant="caption" tone={current ? "default" : "muted"} style={current ? styles.bold : undefined}>{orderStatusLabel(step)}</AppText>
          </View>
        );
      })}
    </View>
  );
}

export function OrderCard({ order, status, startsAt, endsAt, paidKobo, dueKobo, onRenew }: {
  order: OrderSummary;
  status: string;
  startsAt?: string | null;
  endsAt?: string | null;
  paidKobo?: number;
  dueKobo?: number;
  onRenew?: () => void;
}) {
  const settings = useListingSettings();
  const prices = useListingPrices();
  const now = useServerNow();
  const link = waLink(settings.data?.whatsapp, ownerWhatsAppMessage(order));
  const left = endsAt && (status === "live" || status === "expiring_soon") ? countdown(endsAt, now) : "";
  const bank = settings.data?.bank;
  const due = dueKobo ?? order.totalKobo;
  const owing = Math.max(0, due - (paidKobo ?? 0));

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.flex}>
          <AppText variant="caption" tone="muted">Reference</AppText>
          <AppText variant="headline" selectable accessibilityLabel={`Reference ${order.reference.split("").join(" ")}`}>{order.reference}</AppText>
        </View>
        <View style={[styles.pill, { backgroundColor: `${TONE[orderStatusTone(status)]}1A` }]}>
          <AppText variant="caption" style={{ color: TONE[orderStatusTone(status)], fontWeight: "800" }}>{orderStatusLabel(status)}</AppText>
        </View>
      </View>
      {left ? (
        <View style={styles.countdown} accessibilityLiveRegion="polite">
          <Ionicons name="time-outline" size={18} color={status === "expiring_soon" ? colors.warning : colors.success} />
          <AppText variant="subtitle" style={{ color: status === "expiring_soon" ? colors.warning : colors.success }}>{left}</AppText>
          <AppText variant="caption" tone="muted" style={styles.flex}>{`ends ${watDateTime(endsAt)}`}</AppText>
        </View>
      ) : null}
      <Row label="Business" value={order.businessName} />
      <Row label="Plan" value={order.planName ? `${order.planName} · ${durationLabel(order.durationHours)}` : "Custom / Negotiate"} />
      {order.custom ? <Row label="Your request" value={order.custom} /> : null}
      <Row label="Price" value={!prices ? AGREED_WITH_ADMIN : due > 0 ? naira(due) : "To be agreed with the admin"} />
      {prices && paidKobo ? <Row label="Paid" value={`${naira(paidKobo)}${owing > 0 ? ` · ${naira(owing)} left` : ""}`} /> : null}
      <Row label="Starts" value={startsAt ? watDateTime(startsAt) : order.startMode === "scheduled" && order.startAt ? watDateTime(order.startAt) : "As soon as it’s approved"} />
      {endsAt ? <Row label="Ends" value={watDateTime(endsAt)} /> : null}
      <StatusFlow status={status} />
      {link ? (
        <Button label="Chat with Admin on WhatsApp" icon="logo-whatsapp" fullWidth onPress={() => void Linking.openURL(link).catch(() => showToast("WhatsApp isn’t installed on this phone."))} />
      ) : (
        <AppText variant="caption" tone="muted">{settings.isLoading ? "Loading the admin’s WhatsApp number…" : prices ? "The admin will contact you about payment. (No WhatsApp number has been set yet.)" : "The admin will contact you. (No WhatsApp number has been set yet.)"}</AppText>
      )}
      {prices && owing > 0 && (status === "awaiting_payment" || status === "in_discussion") && bank?.account_number ? (
        <View style={styles.bank}>
          <AppText variant="label" tone="accent">Pay by bank transfer</AppText>
          <AppText variant="small" selectable>{[bank.bank, bank.account_name, bank.account_number].filter(Boolean).join(" · ")}</AppText>
          <AppText variant="caption" tone="muted">{`Use ${order.reference} as the narration, then send the receipt to the admin on WhatsApp.${settings.data?.note ? ` ${settings.data.note}` : ""}`}</AppText>
        </View>
      ) : null}
      {onRenew && (status === "live" || status === "expiring_soon" || status === "expired") ? (
        <Button label={status === "expired" ? "Renew listing" : "Renew — add more time"} icon="refresh" variant="secondary" fullWidth onPress={onRenew} />
      ) : null}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <AppText variant="caption" tone="muted" style={styles.rowLabel}>{label}</AppText>
      <AppText variant="small" style={styles.flex}>{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  flex: { flex: 1 },
  bold: { fontWeight: "800" },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  countdown: { flexDirection: "row", alignItems: "center", gap: spacing.xs, backgroundColor: colors.cloud, borderRadius: radius.md, padding: spacing.sm },
  row: { flexDirection: "row", gap: spacing.sm },
  rowLabel: { width: 92 },
  flow: { gap: 6, paddingVertical: spacing.xs },
  step: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 1.5, borderColor: colors.silver, alignItems: "center", justifyContent: "center" },
  dotDone: { backgroundColor: colors.successFill, borderColor: colors.successFill },
  dotCurrent: { backgroundColor: colors.accentFill, borderColor: colors.accentFill },
  outside: { alignSelf: "flex-start", borderWidth: 1.5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 2 },
  bank: { backgroundColor: colors.cloud, borderRadius: radius.md, padding: spacing.sm, gap: 2 },
});
