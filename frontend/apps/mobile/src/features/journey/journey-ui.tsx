/**
 * Journey mode on the Map AI screen.
 *
 * JourneyCard (above the answer sheet): the live "3.2 km away · about 9 min by
 * car" line with Driving / Walking / Okada, Start Journey, then remaining
 * distance, arrival time, mute and Stop; on arrival Call, WhatsApp and Rate.
 * When location is refused it explains why it is needed, offers the phone's
 * settings and a manual start (directions in the phone's maps app).
 *
 * JourneyBanner (top of the map): the next turn and how far away it is.
 */
import { useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from "react-native";
import { useRouter, type Href } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, shadow, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { haptic } from "../../lib/haptics";
import { supabase } from "../../lib/supabase";
import { waLink } from "../listings/format";
import { TRAVEL_MODES, etaClock, formatDistance, formatMinutes } from "./engine";
import { openLocationSettings, useJourney, type Destination } from "./store";

export const LOCATION_REASON = "Epe Lawa uses your location to show distance and guide your journey.";

/** Phone, WhatsApp and page of a published listing with this exact name (for Call / WhatsApp / Rate on arrival). */
async function lookupListing(name: string): Promise<{ phone: string | null; whatsapp: string | null; slug: string | null } | null> {
  try {
    const { data } = await supabase().from("businesses").select("slug,phone,whatsapp").eq("status", "published").ilike("name", name.replace(/[%_]/g, "")).limit(1);
    const row = Array.isArray(data) ? (data[0] as { slug?: string; phone?: string | null; whatsapp?: string | null } | undefined) : undefined;
    return row ? { phone: row.phone ?? null, whatsapp: row.whatsapp ?? null, slug: row.slug ?? null } : null;
  } catch {
    return null;
  }
}

export function JourneyCard({ destination, bottom, onStarted }: { destination: Destination | null; bottom: number; onStarted?: () => void }) {
  const router = useRouter();
  const j = useJourney();
  const [contact, setContact] = useState<{ phone: string | null; whatsapp: string | null; slug: string | null } | null>(null);
  const destKey = destination ? `${destination.lat.toFixed(5)},${destination.lng.toFixed(5)}` : "";
  const activeKey = j.destination ? `${j.destination.lat.toFixed(5)},${j.destination.lng.toFixed(5)}` : "";

  // A new answer with a different place resets a preview (never a running journey).
  useEffect(() => {
    if (j.phase === "preview" && destKey !== activeKey) void j.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [destKey]);
  useEffect(() => {
    if (j.phase === "arrived" && j.destination) void lookupListing(j.destination.name).then(setContact);
    else setContact(null);
  }, [j.phase, j.destination]);

  if (!destination && j.phase === "idle") return null;
  const target = j.destination ?? destination!;
  const manualDirections = () => void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=${j.mode === "walking" ? "walking" : j.mode === "okada" ? "two-wheeler" : "driving"}`);

  if (j.phase === "idle") {
    return (
      <View style={[styles.card, { bottom }]}>
        <Pressable onPress={() => { haptic.tap(); void j.preview(target); }} accessibilityRole="button" accessibilityLabel={`Plan a journey to ${target.name}`} style={styles.planRow}>
          <View style={styles.planIcon}><Ionicons name="navigate" size={18} color={colors.white} /></View>
          <View style={styles.flex}>
            <AppText variant="subtitle" numberOfLines={1}>{`Go to ${target.name}`}</AppText>
            <AppText variant="caption" tone="muted">Distance, time and turn-by-turn guidance</AppText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} />
        </Pressable>
      </View>
    );
  }

  const header = (
    <View style={styles.head}>
      <Ionicons name="flag" size={16} color={colors.royalSteel} />
      <AppText variant="subtitle" numberOfLines={1} style={styles.flex}>{target.name}</AppText>
      {j.phase === "active" ? (
        <Pressable onPress={j.toggleMute} accessibilityRole="button" accessibilityLabel={j.muted ? "Turn spoken guidance on" : "Mute spoken guidance"} style={styles.iconButton}>
          <Ionicons name={j.muted ? "volume-mute" : "volume-high"} size={20} color={colors.heading} />
        </Pressable>
      ) : null}
      {j.phase !== "active" ? (
        <Pressable onPress={() => void j.close()} accessibilityRole="button" accessibilityLabel="Close journey" style={styles.iconButton}>
          <Ionicons name="close" size={20} color={colors.inkMuted} />
        </Pressable>
      ) : null}
    </View>
  );

  if (j.phase === "preview" && (j.permission === "denied" || j.permission === "blocked")) {
    return (
      <View style={[styles.card, { bottom }]}>
        {header}
        <AppText variant="small" tone="soft">{LOCATION_REASON} Location is only used while you are on this page or on a journey, and it is never stored.</AppText>
        <View style={styles.actions}>
          {j.permission === "blocked" ? <Button label="Open settings" size="sm" icon="settings-outline" onPress={openLocationSettings} /> : <Button label="Allow location" size="sm" icon="locate" onPress={() => void j.preview(target)} />}
          <Button label="Start without location" size="sm" variant="secondary" icon="map-outline" onPress={manualDirections} />
        </View>
      </View>
    );
  }

  if (j.phase === "arrived") {
    const call = contact?.phone;
    const wa = waLink(contact?.whatsapp ?? contact?.phone ?? null, `Hello, I found you on EPE LAWA and I have just arrived at ${target.name}.`);
    return (
      <View style={[styles.card, styles.arrived, { bottom }]}>
        <View style={styles.head}>
          <Ionicons name="checkmark-circle" size={22} color={colors.success} />
          <AppText variant="title" style={styles.flex} numberOfLines={2}>{`You have arrived at ${target.name}`}</AppText>
        </View>
        <View style={styles.actions}>
          {call ? <Button label="Call" size="sm" icon="call-outline" onPress={() => void Linking.openURL(`tel:${call.replace(/[^\d+]/g, "")}`)} /> : null}
          {wa ? <Button label="WhatsApp" size="sm" variant="secondary" icon="logo-whatsapp" onPress={() => void Linking.openURL(wa)} /> : null}
          {contact?.slug ? <Button label="Rate" size="sm" variant="secondary" icon="star-outline" onPress={() => router.push(`/business/${contact.slug}` as Href)} /> : null}
          <Button label="Done" size="sm" variant="ghost" onPress={() => void j.close()} />
        </View>
        {!contact ? <AppText variant="caption" tone="muted">Call, WhatsApp and Rate appear for places listed in the EPE LAWA directory.</AppText> : null}
      </View>
    );
  }

  if (j.phase === "active" && j.remaining !== null) {
    return (
      <View style={[styles.card, { bottom }]}>
        {header}
        <View style={styles.stats}>
          <Stat value={formatDistance(j.remaining)} label="left" />
          <Stat value={j.seconds !== null ? formatMinutes(j.seconds) : "…"} label="about" />
          <Stat value={j.seconds !== null ? etaClock(j.seconds) : "…"} label="arrive" />
        </View>
        {j.note ? <AppText variant="caption" tone="muted">{j.note}</AppText> : null}
        <View style={styles.actions}>
          <ModeChips />
          <View style={styles.flex} />
          <Button label="Stop" size="sm" variant="danger" icon="stop-circle-outline" onPress={() => { haptic.warning(); void j.stop("user"); }} />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.card, { bottom }]}>
      {header}
      {j.away ? <AppText variant="body" style={styles.away}>{j.away}</AppText> : (
        <View style={styles.waiting}><ActivityIndicator size="small" color={colors.royalSteel} /><AppText variant="small" tone="muted">Finding your location…</AppText></View>
      )}
      <ModeChips />
      {j.note ? <AppText variant="caption" tone="muted">{j.note}</AppText> : null}
      <View style={styles.actions}>
        <Button label={j.phase === "routing" ? "Getting the route…" : "Start Journey"} icon="navigate" loading={j.phase === "routing"} disabled={!j.position || j.phase === "routing"} onPress={() => { haptic.success(); void j.start().then(() => onStarted?.()); }} />
        <Button label="Maps app" size="sm" variant="ghost" icon="open-outline" onPress={manualDirections} />
      </View>
      <AppText variant="caption" tone="muted">Times are estimates without live traffic. Your location stays on this phone.</AppText>
    </View>
  );
}

function ModeChips() {
  const mode = useJourney((s) => s.mode);
  const setMode = useJourney((s) => s.setMode);
  return (
    <View style={styles.modes} accessibilityRole="radiogroup">
      {TRAVEL_MODES.map((m) => {
        const on = mode === m.value;
        return (
          <Pressable key={m.value} onPress={() => { haptic.select(); setMode(m.value); }} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={m.label} style={[styles.mode, on && styles.modeOn]}>
            <Ionicons name={m.icon} size={16} color={on ? colors.white : colors.heading} />
            <AppText variant="caption" style={[styles.modeText, on && styles.modeTextOn]}>{m.label}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.stat}>
      <AppText variant="headline">{value}</AppText>
      <AppText variant="caption" tone="muted">{label}</AppText>
    </View>
  );
}

const TURN_ICON: Array<[RegExp, keyof typeof Ionicons.glyphMap]> = [
  [/arrive/i, "flag"], [/roundabout/i, "sync"], [/u-turn/i, "return-up-back"], [/left/i, "arrow-back"], [/right/i, "arrow-forward"],
];

export function JourneyBanner({ top }: { top: number }) {
  const phase = useJourney((s) => s.phase);
  const next = useJourney((s) => s.next);
  const toNext = useJourney((s) => s.toNext);
  const offline = useJourney((s) => s.offline);
  const straight = useJourney((s) => s.route?.source === "straight");
  if (phase !== "active") return null;
  const text = straight ? "Head towards your destination" : next?.instruction ?? "Follow the route";
  const icon = TURN_ICON.find(([re]) => re.test(text))?.[1] ?? "arrow-up";
  return (
    <View style={[styles.banner, { top }]} accessibilityLiveRegion="polite" accessibilityRole="summary">
      <View style={styles.bannerIcon}><Ionicons name={icon} size={26} color={colors.white} /></View>
      <View style={styles.flex}>
        {next && !straight ? <AppText variant="headline" tone="inverse">{formatDistance(toNext)}</AppText> : null}
        <AppText variant="body" tone="inverse" numberOfLines={2}>{text}</AppText>
        {offline ? <AppText variant="caption" tone="inverseMuted">Offline — route may be out of date</AppText> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Leaves room on the right for the map's side buttons.
  card: { position: "absolute", left: spacing.md, right: spacing.md + 64, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, ...shadow.raised },
  arrived: { borderWidth: 2, borderColor: colors.success },
  planRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 44 },
  planIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  away: { fontWeight: "700", color: colors.heading },
  waiting: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  modes: { flexDirection: "row", gap: spacing.xs, flexWrap: "wrap" },
  mode: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: spacing.sm, minHeight: 36, borderRadius: radius.pill, backgroundColor: colors.mist },
  modeOn: { backgroundColor: colors.accentFill },
  modeText: { color: colors.heading, fontWeight: "700" },
  modeTextOn: { color: colors.white },
  actions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: spacing.sm },
  stats: { flexDirection: "row", gap: spacing.md },
  stat: { flex: 1 },
  banner: { position: "absolute", left: spacing.md, right: spacing.md, flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.navy, borderRadius: radius.lg, padding: spacing.md, ...shadow.raised },
  bannerIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.accentFill, alignItems: "center", justifyContent: "center" },
});
