/**
 * "How long should your listing run?" — plans set by the admin (24 hours to 12
 * months), add-ons, a promo code and Custom / Negotiate, with the price worked
 * out live by the server (listing_quote). The start is either "as soon as it
 * is approved" or a chosen date and time in West Africa Time.
 */
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { TextField } from "../../components/ui/text-field";
import { Chip } from "../../components/ui/chip";
import { fetchAddons, fetchPlans, fetchQuote } from "./api";
import { durationLabel, naira } from "./format";
import type { PlanDraft } from "../discover/submit";

export function PlanPicker({ value, error, onChange }: { value: PlanDraft; error?: string; onChange: (next: PlanDraft) => void }) {
  const plans = useQuery({ queryKey: ["listings", "plans"], queryFn: fetchPlans, staleTime: 5 * 60_000 });
  const addons = useQuery({ queryKey: ["listings", "addons"], queryFn: fetchAddons, staleTime: 5 * 60_000 });
  const [promo, setPromo] = useState(value.promo);
  // Debounce the promo code so the quote is not asked on every key.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (promo !== value.promo) onChange({ ...value, promo });
    }, 500);
    return () => clearTimeout(timer);
  }, [promo, value, onChange]);
  const quote = useQuery({
    queryKey: ["listings", "quote", value.planId, value.promo, value.addons.join(",")],
    queryFn: () => fetchQuote(value.planId!, value.promo, value.addons),
    enabled: Boolean(value.planId) && !value.negotiate,
    staleTime: 60_000,
  });
  const set = (patch: Partial<PlanDraft>) => onChange({ ...value, ...patch });
  const q = quote.data;

  return (
    <View style={styles.wrap}>
      {plans.isError ? <AppText variant="caption" tone="danger" onPress={() => void plans.refetch()}>Plans didn’t load — tap to retry</AppText> : null}
      <View style={styles.plans}>
        {(plans.data ?? []).map((plan) => {
          const selected = !value.negotiate && value.planId === plan.id;
          return (
            <Pressable key={plan.id} onPress={() => set({ planId: plan.id, negotiate: false })} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={`${plan.name}, ${durationLabel(plan.duration_hours)}, ${plan.price_kobo > 0 ? naira(plan.price_kobo) : "price on request"}`} style={[styles.plan, selected && styles.planSelected]}>
              {plan.badge ? (
                <View style={[styles.badge, plan.badge === "featured" ? styles.badgeFeatured : styles.badgePopular]}>
                  <AppText variant="caption" style={styles.badgeText}>{plan.badge === "featured" ? "Featured" : "Most popular"}</AppText>
                </View>
              ) : null}
              <AppText variant="subtitle" numberOfLines={1}>{plan.name}</AppText>
              <AppText variant="caption" tone="muted">{durationLabel(plan.duration_hours)}</AppText>
              <AppText variant="title" style={styles.price}>{plan.price_kobo > 0 ? naira(plan.price_kobo) : "Ask admin"}</AppText>
              {selected ? <Ionicons name="checkmark-circle" size={20} color={colors.royalSteel} style={styles.tick} /> : null}
            </Pressable>
          );
        })}
        <Pressable onPress={() => set({ negotiate: true, planId: null })} accessibilityRole="radio" accessibilityState={{ selected: value.negotiate }} style={[styles.plan, value.negotiate && styles.planSelected]}>
          <AppText variant="subtitle">Custom / Negotiate</AppText>
          <AppText variant="caption" tone="muted">Agree a length and price with the admin</AppText>
          {value.negotiate ? <Ionicons name="checkmark-circle" size={20} color={colors.royalSteel} style={styles.tick} /> : null}
        </Pressable>
      </View>

      {value.negotiate ? (
        <TextField label="What do you need?" value={value.custom} onChangeText={(custom) => set({ custom: custom.slice(0, 1000) })} multiline placeholder="e.g. 3 weeks during the Epe Fish Festival, budget around ₦15,000" />
      ) : (
        <>
          {(addons.data ?? []).length ? (
            <View style={styles.addons}>
              <AppText variant="caption" style={styles.label}>Add-ons</AppText>
              <View style={styles.chips}>
                {(addons.data ?? []).map((addon) => {
                  const on = value.addons.includes(addon.id);
                  return <Chip key={addon.id} label={`${addon.name} · ${naira(addon.price_kobo)}`} selected={on} onPress={() => set({ addons: on ? value.addons.filter((id) => id !== addon.id) : [...value.addons, addon.id] })} />;
                })}
              </View>
            </View>
          ) : null}
          <TextField label="Promo code" value={promo} onChangeText={(text) => setPromo(text.toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 24))} autoCapitalize="characters" placeholder="Optional"
            hint={q?.message === "promo_applied" ? `Code applied: −${naira(q.discount_kobo)}` : undefined}
            error={q?.message === "promo_invalid" ? "That code isn’t valid or has expired." : undefined} />
          {value.planId ? (
            <View style={styles.total} accessibilityLiveRegion="polite">
              <View style={styles.flex}>
                <AppText variant="caption" tone="muted">{quote.isFetching ? "Working out the price…" : "Your price"}</AppText>
                {q?.ok && (q.discount_kobo ?? 0) > 0 ? <AppText variant="caption" tone="muted" style={styles.strike}>{naira(q.list_kobo)}</AppText> : null}
              </View>
              <AppText variant="headline">{q?.ok ? ((q.total_kobo ?? 0) > 0 ? naira(q.total_kobo) : "Agreed with admin") : "—"}</AppText>
            </View>
          ) : null}
        </>
      )}

      <AppText variant="caption" style={styles.label}>When should it start?</AppText>
      <View style={styles.chips}>
        <Chip label="As soon as it’s approved" selected={value.startMode === "on_approval"} onPress={() => set({ startMode: "on_approval" })} />
        <Chip label="On a date I choose" selected={value.startMode === "scheduled"} onPress={() => set({ startMode: "scheduled" })} />
      </View>
      {value.startMode === "scheduled" ? (
        <View style={styles.row}>
          <View style={styles.flex}><TextField label="Date (YYYY-MM-DD)" value={value.startDate} onChangeText={(startDate) => set({ startDate: startDate.replace(/[^0-9-]/g, "").slice(0, 10) })} keyboardType="numbers-and-punctuation" placeholder="2027-02-01" /></View>
          <View style={styles.time}><TextField label="Time (WAT)" value={value.startTime} onChangeText={(startTime) => set({ startTime: startTime.replace(/[^0-9:]/g, "").slice(0, 5) })} keyboardType="numbers-and-punctuation" placeholder="09:00" /></View>
        </View>
      ) : null}
      <AppText variant="caption" tone={error ? "danger" : "muted"}>
        {error ?? "The clock starts when your listing goes live (server time, WAT) and it ends automatically. Prices are confirmed by the admin; you pay only after you agree."}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  flex: { flex: 1 },
  plans: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  plan: { flexGrow: 1, flexBasis: 150, minHeight: 96, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: 2, borderWidth: 1.5, borderColor: colors.hairline },
  planSelected: { borderColor: colors.royalSteel, backgroundColor: colors.mist },
  price: { marginTop: spacing.xs },
  tick: { position: "absolute", right: spacing.sm, top: spacing.sm },
  badge: { alignSelf: "flex-start", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1, marginBottom: 2 },
  badgeFeatured: { backgroundColor: colors.focus },
  badgePopular: { backgroundColor: colors.successSoft },
  badgeText: { color: colors.heading, fontWeight: "800" },
  addons: { gap: spacing.xs },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  label: { fontWeight: "700", color: colors.inkSoft },
  total: { flexDirection: "row", alignItems: "center", backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  strike: { textDecorationLine: "line-through" },
  row: { flexDirection: "row", gap: spacing.sm },
  time: { width: 120 },
});
