import { useCallback, useEffect, useRef, useState } from "react";
import { Animated, Easing, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { ScrollView } from "../../../src/components/ui/scroll";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../../src/theme";
import { AppText } from "../../../src/components/ui/text";
import { Chip } from "../../../src/components/ui/chip";
import { EmptyState, ErrorState, SkeletonRow } from "../../../src/components/ui/state-views";
import { useTabContentPadding } from "../../../src/components/ui/tab-bar";
import { STATIONS, stationLabel } from "../../../src/features/radio/stations";
import { currentStation, isActive, statusMessage, useRadioStore } from "../../../src/features/radio/store";
import { DAY_NAMES, formatTime, nextSlotOn, slotOnAir, slotsForDay, useRadioSchedule } from "../../../src/features/radio/queries";
import { lagosDay } from "../../../src/lib/dates";
import { haptic } from "../../../src/lib/haptics";
import { useRouter } from "expo-router";
import { HEADER_NUDGE } from "../../../src/components/ui/detail-header";

function lagosMinute(now = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

/** Concentric rings that breathe while audio plays. */
function Pulse({ active }: { active: boolean }) {
  const rings = useRef([0, 1].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (!active) {
      rings.forEach((ring) => ring.setValue(0));
      return;
    }
    const loops = rings.map((ring, index) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(index * 900),
          Animated.timing(ring, { toValue: 1, duration: 1800, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(ring, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      ),
    );
    loops.forEach((loop) => loop.start());
    return () => loops.forEach((loop) => loop.stop());
  }, [active, rings]);
  return (
    <>
      {rings.map((ring, index) => (
        <Animated.View
          key={index}
          style={[
            styles.ring,
            {
              opacity: ring.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
              transform: [{ scale: ring.interpolate({ inputRange: [0, 1], outputRange: [1, 1.8] }) }],
            },
          ]}
        />
      ))}
    </>
  );
}

const SLEEP_CHOICES = [15, 30, 60, 90] as const;

/** "Stops in 24 min" — refreshed every 30 s while a timer runs. */
function useSleepLabel(sleepAt: number | null): string | null {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!sleepAt) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [sleepAt]);
  if (!sleepAt) return null;
  const minutes = Math.max(1, Math.ceil((sleepAt - now) / 60_000));
  return `Stops in ${minutes} min`;
}

export default function RadioScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomPadding = useTabContentPadding();
  const snapshot = useRadioStore();
  const schedule = useRadioSchedule();
  const today = lagosDay();
  const [day, setDay] = useState(today);
  const [refreshing, setRefreshing] = useState(false);
  const sleepLabel = useSleepLabel(snapshot.sleepAt);
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);

  const station = currentStation(snapshot);
  const active = isActive(snapshot.status);
  const busy = snapshot.status === "connecting" || snapshot.status === "slow";
  const slots = schedule.data ? slotsForDay(schedule.data, day) : [];
  const nowMinute = lagosMinute();
  const onAir = schedule.data ? slotOnAir(schedule.data, today, nowMinute) : null;
  // "Up next": the next published programme on any day (wraps around the week).
  const upNext = schedule.data ? nextSlotOn(schedule.data, today, nowMinute) : null;
  // The Thursday show has its own push alert; this card deep-links to the settings.
  const thursdayShow = schedule.data?.some((slot) => slot.day_of_week === 4 && slot.starts_at.startsWith("13:30")) ?? false;

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await schedule.refetch();
    } finally {
      setRefreshing(false);
    }
  }, [schedule]);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingBottom: bottomPadding }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.royalSteel]} tintColor={colors.white} progressViewOffset={insets.top} />}
      showsVerticalScrollIndicator={false}
    >
      <LinearGradient colors={[colors.midnight, colors.navy, colors.royalSteel]} style={[styles.player, { paddingTop: HEADER_NUDGE + insets.top + spacing.lg }]}>
        <View style={styles.liveRow}>
          <View style={[styles.liveBadge, snapshot.status === "playing" && styles.liveBadgeOn]}>
            <View style={styles.liveDot} />
            <AppText variant="label" tone="inverse">
              {snapshot.status === "playing" ? "Live" : "Radio"}
            </AppText>
          </View>
          <AppText variant="label" tone="inverseMuted">
            EPE LAWA Radio
          </AppText>
        </View>

        <View style={styles.dialWrap}>
          <Pulse active={snapshot.status === "playing"} />
          <Pressable
            onPress={() => {
              haptic.tap();
              if (active) snapshot.pause();
              else void snapshot.play();
            }}
            accessibilityRole="button"
            accessibilityLabel={active ? `Pause ${stationLabel(station)}` : `Play ${stationLabel(station)}`}
            style={({ pressed }) => [styles.dial, pressed && styles.pressed]}
          >
            <Ionicons name={busy ? "radio" : active ? "pause" : "play"} size={44} color={colors.heading} style={!active && !busy ? { marginLeft: 6 } : undefined} />
          </Pressable>
        </View>

        <AppText variant="display" tone="inverse" style={styles.center}>
          {station.name}
        </AppText>
        <AppText variant="subtitle" tone="inverseMuted" style={styles.center}>
          {station.frequency}
          {onAir ? `  ·  ${onAir.programme}` : ""}
        </AppText>
        {upNext ? (
          <Pressable
            onPress={() => {
              haptic.select();
              setDay(upNext.day);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Up next: ${upNext.slot.programme}, ${DAY_NAMES[upNext.day]} at ${formatTime(upNext.slot.starts_at)}. Opens the schedule.`}
            style={({ pressed }) => [styles.upNext, pressed && styles.pressed]}
          >
            <Ionicons name="time-outline" size={13} color={colors.iceBlue} />
            <AppText variant="small" tone="inverse" style={styles.center}>
              {`Up next · ${DAY_NAMES[upNext.day]} ${formatTime(upNext.slot.starts_at)} — ${upNext.slot.programme}`}
            </AppText>
          </Pressable>
        ) : null}
        <AppText variant="small" tone="inverse" style={[styles.center, styles.status]} accessibilityLiveRegion="polite">
          {statusMessage(snapshot)}
        </AppText>
        {snapshot.started ? (
          <Pressable onPress={() => { haptic.tap(); snapshot.stop(); }} accessibilityRole="button" accessibilityLabel="Stop radio" style={({ pressed }) => [styles.stop, pressed && styles.pressed]}>
            <Ionicons name="stop" size={14} color={colors.white} />
            <AppText variant="small" tone="inverse" style={styles.bold}>
              Stop
            </AppText>
          </Pressable>
        ) : null}
      </LinearGradient>

      <View style={styles.sleepCard}>
        <View style={styles.sleepHead}>
          <View style={styles.sleepIcon}>
            <Ionicons name="moon" size={16} color={colors.royalSteel} />
          </View>
          <View style={styles.flex}>
            <AppText variant="subtitle">Sleep timer</AppText>
            <AppText variant="caption">{sleepLabel ?? "Fall asleep to the radio — it stops by itself."}</AppText>
          </View>
        </View>
        <View style={styles.sleepChoices}>
          {SLEEP_CHOICES.map((minutes) => (
            <Chip
              key={minutes}
              label={`${minutes} min`}
              selected={Boolean(snapshot.sleepAt) && sleepMinutes === minutes}
              onPress={() => {
                haptic.select();
                setSleepMinutes(minutes);
                snapshot.setSleepTimer(minutes);
              }}
            />
          ))}
          {snapshot.sleepAt ? (
            <Chip
              label="Off"
              selected={false}
              onPress={() => {
                haptic.select();
                snapshot.setSleepTimer(0);
              }}
            />
          ) : null}
        </View>
      </View>

      <View style={styles.body}>
        {thursdayShow ? (
          <Pressable
            onPress={() => { haptic.select(); router.push("/notifications"); }}
            accessibilityRole="button"
            accessibilityLabel="Get the alert when the Thursday 1:30 pm show goes on air"
            style={({ pressed }) => [styles.reminderCard, pressed && styles.pressed]}
          >
            <View style={styles.reminderIcon}>
              <Ionicons name="notifications-outline" size={18} color={colors.royalSteel} />
            </View>
            <View style={styles.flex}>
              <AppText variant="subtitle">Thursday 1:30 pm alert</AppText>
              <AppText variant="caption">Get a notification the moment the show goes on air — even with the app closed.</AppText>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.silver} />
          </Pressable>
        ) : null}
        <AppText variant="label" tone="accent">
          Stations
        </AppText>
        <View style={styles.stations}>
          {STATIONS.map((item) => {
            const selected = item.id === snapshot.stationId;
            const playingThis = selected && active;
            return (
              <Pressable
                key={item.id}
                onPress={() => {
                  haptic.select();
                  if (!selected) {
                    snapshot.selectStation(item.id);
                    if (!active) void useRadioStore.getState().play();
                  } else if (!active) void snapshot.play();
                  else snapshot.pause();
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`${stationLabel(item)}${playingThis ? ", playing" : ""}`}
                style={({ pressed }) => [styles.station, selected && styles.stationOn, pressed && styles.pressed]}
              >
                <View style={[styles.stationIcon, selected && styles.stationIconOn]}>
                  <Ionicons name={playingThis ? "volume-high" : "radio-outline"} size={20} color={selected ? colors.white : colors.royalSteel} />
                </View>
                <View style={styles.flex}>
                  <AppText variant="subtitle">{item.name}</AppText>
                  <AppText variant="caption">{item.note ?? item.frequency}</AppText>
                </View>
                <Ionicons name={playingThis ? "pause-circle" : "play-circle"} size={30} color={selected ? colors.royalSteel : colors.silver} />
              </Pressable>
            );
          })}
        </View>

        <View style={styles.scheduleHead}>
          <AppText variant="title">{day === today ? "On air today" : `${DAY_NAMES[day]}’s schedule`}</AppText>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.days} style={styles.bleed}>
          {DAY_NAMES.map((name, index) => (
            <Chip key={name} label={index === today ? "Today" : name.slice(0, 3)} selected={day === index} onPress={() => setDay(index)} role="tab" />
          ))}
        </ScrollView>

        {schedule.isPending ? (
          <>
            <SkeletonRow height={64} />
            <SkeletonRow height={64} />
          </>
        ) : schedule.isError ? (
          <ErrorState error={schedule.error} onRetry={() => void schedule.refetch()} />
        ) : slots.length === 0 ? (
          <EmptyState icon="calendar-outline" title="No programmes listed" note="The EPE LAWA programme schedule for this day hasn’t been published yet. The stations above stream live around the clock." />
        ) : (
          <View style={styles.slots}>
            {slots.map((slot) => {
              const live = onAir?.id === slot.id;
              return (
                <View key={slot.id} style={[styles.slot, live && styles.slotLive]}>
                  <View style={styles.slotTime}>
                    <AppText variant="small" style={styles.bold}>
                      {formatTime(slot.starts_at)}
                    </AppText>
                    <AppText variant="caption">{formatTime(slot.ends_at)}</AppText>
                  </View>
                  <View style={styles.flex}>
                    <AppText variant="subtitle">{slot.programme || "Programme"}</AppText>
                    {slot.note ? <AppText variant="caption">{slot.note}</AppText> : null}
                  </View>
                  {live ? (
                    <View style={styles.onAirTag}>
                      <AppText variant="label" tone="inverse">
                        On air
                      </AppText>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1 },
  bold: { fontWeight: "700" },
  center: { textAlign: "center" },
  pressed: { opacity: 0.88, transform: [{ scale: 0.98 }] },
  upNext: { alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: "rgba(255,255,255,0.12)" },
  player: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm, borderBottomLeftRadius: radius.xl + 6, borderBottomRightRadius: radius.xl + 6 },
  liveRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  liveBadge: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing.sm, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: "rgba(255,255,255,0.14)" },
  liveBadgeOn: { backgroundColor: colors.live },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.surface },
  dialWrap: { alignSelf: "center", width: 180, height: 180, alignItems: "center", justifyContent: "center", marginVertical: spacing.lg },
  ring: { position: "absolute", width: 130, height: 130, borderRadius: 65, backgroundColor: colors.iceBlue },
  dial: { width: 130, height: 130, borderRadius: 65, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", borderWidth: 6, borderColor: "rgba(167,197,245,0.6)" },
  status: { opacity: 0.9, marginTop: spacing.xs },
  stop: { alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: spacing.lg, borderRadius: radius.pill, backgroundColor: "rgba(255,255,255,0.16)", marginTop: spacing.sm },
  sleepCard: { marginHorizontal: spacing.lg, marginTop: spacing.lg, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  reminderCard: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  reminderIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: colors.mist },
  sleepHead: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  sleepIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  sleepChoices: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  body: { padding: spacing.lg, gap: spacing.md },
  stations: { gap: spacing.sm },
  station: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: 1, borderColor: colors.hairline },
  stationOn: { borderColor: colors.cobalt, backgroundColor: colors.mist },
  stationIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  stationIconOn: { backgroundColor: colors.accentFill },
  scheduleHead: { marginTop: spacing.md },
  bleed: { marginHorizontal: -spacing.lg },
  days: { gap: spacing.sm, paddingHorizontal: spacing.lg },
  slots: { gap: spacing.sm },
  slot: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.hairline },
  slotLive: { borderColor: colors.live, borderWidth: 1 },
  slotTime: { width: 72 },
  onAirTag: { backgroundColor: colors.live, borderRadius: radius.pill, paddingHorizontal: spacing.sm, paddingVertical: 3 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../../../src/components/ui/route-error";
