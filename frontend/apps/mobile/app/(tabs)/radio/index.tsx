import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Screen } from "../../../src/components/ui/screen";
import { AppText } from "../../../src/components/ui/text";
import { Card } from "../../../src/components/ui/card";
import { ErrorState, EmptyState, SkeletonRow } from "../../../src/components/ui/state-views";
import { colors, spacing, radius } from "../../../src/theme";
import { STATIONS, stationLabel, type RadioStation } from "../../../src/features/radio/stations";
import { isActive, statusMessage, useRadioStore } from "../../../src/features/radio/store";
import { DAY_NAMES, formatTime, slotsForDay, useRadioSchedule } from "../../../src/features/radio/queries";

export default function RadioScreen() {
  const snapshot = useRadioStore();
  const schedule = useRadioSchedule();
  const today = new Date().getDay();
  const todaysSlots = schedule.data ? slotsForDay(schedule.data, today) : [];
  const active = isActive(snapshot.status);

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={schedule.isRefetching} onRefresh={() => void schedule.refetch()} tintColor={colors.forest} />
        }
      >
        <AppText variant="headline">Radio</AppText>
        <AppText variant="caption" style={styles.tagline}>
          The Voice of Epe Division, live.
        </AppText>

        {/* Polite live region so TalkBack announces playback changes. */}
        <AppText style={styles.srOnly} accessibilityLiveRegion="polite">
          {statusMessage(snapshot)}
        </AppText>
        <AppText variant="body" style={styles.status}>
          {statusMessage(snapshot)}
        </AppText>

        <View style={styles.stationList}>
          {STATIONS.map((station) => (
            <StationCard
              key={station.id}
              station={station}
              selected={snapshot.stationId === station.id}
              stationActive={active && snapshot.stationId === station.id}
              playing={snapshot.status === "playing" && snapshot.stationId === station.id}
              connecting={snapshot.status !== "playing" && active && snapshot.stationId === station.id}
              onPlay={() => void snapshot.play()}
              onPause={snapshot.pause}
              onSelect={() => snapshot.selectStation(station.id)}
            />
          ))}
        </View>

        <AppText variant="title" style={styles.sectionTitle}>
          On air today — {DAY_NAMES[today]}
        </AppText>
        {schedule.isLoading ? (
          <View style={styles.scheduleList}>
            <SkeletonRow height={64} />
            <SkeletonRow height={64} />
          </View>
        ) : schedule.isError ? (
          <ErrorState note="The programme guide could not be loaded." onRetry={() => void schedule.refetch()} />
        ) : todaysSlots.length === 0 ? (
          <EmptyState
            title="No programmes listed for today"
            note="The programme guide is updated as schedules are published."
          />
        ) : (
          <View style={styles.scheduleList}>
            {todaysSlots.map((slot) => (
              <Card key={slot.id} style={styles.slotCard}>
                <View style={styles.slotRow}>
                  <AppText variant="title" style={styles.slotName}>
                    {slot.programme}
                  </AppText>
                  <AppText variant="caption">
                    {formatTime(slot.starts_at)} – {formatTime(slot.ends_at)}
                  </AppText>
                </View>
                {slot.note ? <AppText variant="caption">{slot.note}</AppText> : null}
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

function StationCard({
  station,
  selected,
  stationActive,
  playing,
  connecting,
  onPlay,
  onPause,
  onSelect,
}: {
  station: RadioStation;
  selected: boolean;
  stationActive: boolean;
  playing: boolean;
  connecting: boolean;
  onPlay: () => void;
  onPause: () => void;
  onSelect: () => void;
}) {
  return (
    <Card style={[styles.stationCard, selected && styles.stationCardSelected]}>
      <Pressable
        onPress={onSelect}
        accessibilityRole="button"
        accessibilityLabel={`Select ${stationLabel(station)}`}
        hitSlop={8}
      >
        <View style={styles.stationHeader}>
          <AppText variant="title">{stationLabel(station)}</AppText>
          {stationActive ? (
            <View style={styles.liveBadge}>
              <View style={[styles.liveDot, connecting && styles.liveDotConnecting]} />
              <AppText variant="caption" style={styles.liveText}>
                {playing ? "LIVE" : "CONNECTING"}
              </AppText>
            </View>
          ) : null}
        </View>
        {station.note ? (
          <AppText variant="caption" style={styles.stationNote}>
            {station.note}
          </AppText>
        ) : null}
      </Pressable>
      <Pressable
        onPress={stationActive ? onPause : onPlay}
        accessibilityRole="button"
        accessibilityLabel={stationActive ? `Pause ${stationLabel(station)}` : `Play ${stationLabel(station)}`}
        style={({ pressed }) => [styles.playButton, playing && styles.playButtonPlaying, pressed && styles.playButtonPressed]}
      >
        <Ionicons name={stationActive ? "pause" : "play"} size={20} color={colors.ivory} style={playing ? undefined : styles.playIcon} />
      </Pressable>
    </Card>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxl, gap: spacing.md },
  tagline: { marginTop: -spacing.sm },
  status: { color: colors.forest, fontWeight: "600" },
  srOnly: { position: "absolute", width: 1, height: 1, opacity: 0 },
  stationList: { gap: spacing.md },
  stationCard: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.md },
  stationCardSelected: { borderColor: colors.forest, borderWidth: 1 },
  stationHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  stationNote: { marginTop: spacing.xs, flexShrink: 1 },
  liveBadge: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.danger },
  liveDotConnecting: { backgroundColor: colors.warning },
  liveText: { color: colors.danger, fontWeight: "700" },
  playButton: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.forest,
    alignItems: "center",
    justifyContent: "center",
  },
  playButtonPlaying: { backgroundColor: colors.danger },
  playButtonPressed: { opacity: 0.85 },
  playIcon: { marginLeft: 2 },
  sectionTitle: { marginTop: spacing.md },
  scheduleList: { gap: spacing.sm },
  slotCard: { paddingVertical: spacing.md },
  slotRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.md },
  slotName: { flexShrink: 1 },
});
