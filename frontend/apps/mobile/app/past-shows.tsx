/**
 * Past shows — recorded Live News broadcasts the newsroom has offered as
 * downloads. Download once (progress and size shown), then play offline as
 * often as you like; delete any time. Live needs data; downloads are recordings.
 */
import { useEffect } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { DetailHeader, DETAIL_BAR_HEIGHT } from "../src/components/ui/detail-header";
import { EmptyState, ErrorState, SkeletonRow } from "../src/components/ui/state-views";
import { confirmDialog } from "../src/components/ui/dialog";
import { haptic } from "../src/lib/haptics";
import { relativeTime } from "../src/lib/dates";
import { approxDownloadBytes, formatDuration, percent, type Recording } from "../src/features/recordings/core";
import { fetchRecordings, RECORDINGS_QUERY_KEY } from "../src/features/recordings/api";
import { totalSavedBytes, useDownloads, type SavedShow } from "../src/features/recordings/downloads";
import { useShowPlayer } from "../src/features/recordings/player";
import { formatBytes } from "../src/features/data/usage-core";

type Row = { kind: "remote"; show: Recording; saved: SavedShow | null } | { kind: "local"; saved: SavedShow };

function NowPlaying() {
  const { currentId, playing, position, duration, toggle, seekBy, stop } = useShowPlayer();
  const saved = useDownloads((s) => (currentId ? s.saved[currentId] : undefined));
  if (!currentId || !saved) return null;
  const fill = duration > 0 ? Math.min(1, position / duration) : 0;
  return (
    <View style={styles.player}>
      <View style={styles.playerTop}>
        <View style={{ flex: 1 }}>
          <AppText variant="label" tone="inverseMuted">Playing offline · no data</AppText>
          <AppText variant="subtitle" tone="inverse" numberOfLines={1}>{saved.title}</AppText>
        </View>
        <Pressable onPress={() => { haptic.select(); stop(); }} accessibilityRole="button" accessibilityLabel="Stop" hitSlop={10} style={styles.playerClose}>
          <Ionicons name="close" size={20} color={colors.white} />
        </Pressable>
      </View>
      <View style={styles.track}><View style={[styles.trackFill, { width: `${fill * 100}%` }]} /></View>
      <View style={styles.playerRow}>
        <AppText variant="caption" tone="inverseMuted">{formatDuration(position) || "0:00"}</AppText>
        <View style={styles.playerButtons}>
          <Pressable onPress={() => { haptic.select(); seekBy(-15); }} accessibilityRole="button" accessibilityLabel="Back 15 seconds" hitSlop={8}>
            <Ionicons name="play-back" size={24} color={colors.white} />
          </Pressable>
          <Pressable onPress={() => { haptic.tap(); toggle(); }} accessibilityRole="button" accessibilityLabel={playing ? "Pause" : "Play"} style={({ pressed }) => [styles.playButton, pressed && { transform: [{ scale: 0.92 }] }]}>
            <Ionicons name={playing ? "pause" : "play"} size={24} color={colors.midnight} />
          </Pressable>
          <Pressable onPress={() => { haptic.select(); seekBy(30); }} accessibilityRole="button" accessibilityLabel="Forward 30 seconds" hitSlop={8}>
            <Ionicons name="play-forward" size={24} color={colors.white} />
          </Pressable>
        </View>
        <AppText variant="caption" tone="inverseMuted">{formatDuration(duration) || "--:--"}</AppText>
      </View>
    </View>
  );
}

function ShowRow({ row }: { row: Row }) {
  const saved = row.saved;
  const show = row.kind === "remote" ? row.show : null;
  const id = show?.id ?? saved!.id;
  const title = show?.title ?? saved!.title;
  const recordedAt = show?.recordedAt ?? saved!.recordedAt;
  const duration = show?.durationSeconds ?? saved?.durationSeconds ?? null;
  const progress = useDownloads((s) => s.progress[id]);
  const error = useDownloads((s) => s.errors[id]);
  const { download, cancel, remove } = useDownloads.getState();
  const play = useShowPlayer((s) => s.play);
  const currentId = useShowPlayer((s) => s.currentId);
  const stop = useShowPlayer((s) => s.stop);

  const size = saved ? formatBytes(saved.bytes) : progress?.total ? formatBytes(progress.total) : approxDownloadBytes(duration) ? `about ${formatBytes(approxDownloadBytes(duration)!)}` : null;
  const meta = [relativeTime(recordedAt), formatDuration(duration), size].filter(Boolean).join(" · ");

  async function onDelete() {
    const ok = await confirmDialog({ title: "Delete this download?", message: `${title} will be removed from this phone. You can download it again while it is offered.`, confirmLabel: "Delete", destructive: true, icon: "trash-outline" });
    if (!ok) return;
    if (currentId === id) stop();
    haptic.warning();
    remove(id);
  }

  return (
    <View style={styles.row}>
      <Pressable
        disabled={!saved}
        onPress={saved ? () => { haptic.tap(); void play(saved); } : undefined}
        accessibilityRole={saved ? "button" : "text"}
        accessibilityLabel={saved ? `Play ${title} offline` : title}
        style={({ pressed }) => [styles.rowMain, pressed && styles.rowPressed]}
      >
        <View style={[styles.icon, saved && styles.iconSaved]}>
          <Ionicons name={saved ? (currentId === id ? "volume-high" : "play") : "mic-outline"} size={20} color={saved ? colors.white : colors.royalSteel} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="subtitle" numberOfLines={2}>{title}</AppText>
          <AppText variant="caption" tone="muted">{meta}</AppText>
          {saved ? <AppText variant="caption" style={styles.offline}>Downloaded · plays offline</AppText> : null}
          {show?.summary && !saved ? <AppText variant="caption" tone="soft" numberOfLines={2}>{show.summary}</AppText> : null}
          {progress ? (
            <View style={styles.progressWrap}>
              <View style={styles.track}><View style={[styles.trackFillBlue, { width: `${percent(progress.written, progress.total)}%` }]} /></View>
              <AppText variant="caption" tone="muted">
                {progress.total ? `${percent(progress.written, progress.total)}% · ${formatBytes(progress.written)} of ${formatBytes(progress.total)}` : `Starting… ${formatBytes(progress.written)}`}
              </AppText>
            </View>
          ) : null}
          {error ? <AppText variant="caption" style={{ color: colors.danger }}>{error}</AppText> : null}
        </View>
      </Pressable>
      {progress ? (
        <Pressable onPress={() => { haptic.select(); cancel(id); }} accessibilityRole="button" accessibilityLabel={`Cancel download of ${title}`} hitSlop={8} style={styles.action}>
          <Ionicons name="close-circle-outline" size={26} color={colors.inkMuted} />
        </Pressable>
      ) : saved ? (
        <Pressable onPress={() => void onDelete()} accessibilityRole="button" accessibilityLabel={`Delete download of ${title}`} hitSlop={8} style={styles.action}>
          <Ionicons name="trash-outline" size={22} color={colors.danger} />
        </Pressable>
      ) : show ? (
        <Pressable onPress={() => { haptic.tap(); void download(show); }} accessibilityRole="button" accessibilityLabel={`Download ${title}`} hitSlop={8} style={styles.action}>
          <Ionicons name="download-outline" size={24} color={colors.royalSteel} />
        </Pressable>
      ) : null}
    </View>
  );
}

export default function PastShowsScreen() {
  const insets = useSafeAreaInsets();
  const hydrate = useDownloads((s) => s.hydrate);
  const saved = useDownloads((s) => s.saved);
  const hydrated = useDownloads((s) => s.hydrated);
  const shows = useQuery({ queryKey: RECORDINGS_QUERY_KEY, queryFn: fetchRecordings, staleTime: 10 * 60_000, gcTime: 24 * 60 * 60_000, retry: 1 });

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  const remote = shows.data ?? [];
  const remoteIds = new Set(remote.map((s) => s.id));
  const rows: Row[] = [
    ...remote.map((show): Row => ({ kind: "remote", show, saved: saved[show.id] ?? null })),
    // Downloads stay on the phone after the newsroom stops offering them.
    ...Object.values(saved).filter((s) => !remoteIds.has(s.id)).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)).map((s): Row => ({ kind: "local", saved: s })),
  ];
  const used = totalSavedBytes(saved);
  const count = Object.keys(saved).length;

  async function deleteAll() {
    const ok = await confirmDialog({ title: "Delete all downloads?", message: `Frees ${formatBytes(used)} on this phone.`, confirmLabel: "Delete all", destructive: true, icon: "trash-outline" });
    if (!ok) return;
    useShowPlayer.getState().stop();
    useDownloads.getState().removeAll();
  }

  return (
    <View style={styles.screen}>
      <DetailHeader title="Past shows" />
      <FlatList
        data={rows}
        keyExtractor={(row) => (row.kind === "remote" ? row.show.id : row.saved.id)}
        renderItem={({ item }) => <ShowRow row={item} />}
        contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.sm, paddingBottom: insets.bottom + spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.sm }}
        refreshControl={<RefreshControl refreshing={shows.isRefetching} onRefresh={() => void shows.refetch()} tintColor={colors.royalSteel} colors={[colors.royalSteel]} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <NowPlaying />
            <View style={styles.explain}>
              <Ionicons name="information-circle-outline" size={20} color={colors.royalSteel} />
              <AppText variant="caption" tone="soft" style={{ flex: 1 }}>
                Live needs data. Downloads are recordings of earlier broadcasts: download once on Wi-Fi, then listen offline with no data. Shows are offered for up to 30 days.
              </AppText>
            </View>
            {count ? (
              <View style={styles.storage}>
                <AppText variant="caption" tone="muted">{count} downloaded · {formatBytes(used)} on this phone</AppText>
                <Pressable onPress={() => void deleteAll()} accessibilityRole="button" accessibilityLabel="Delete all downloads" hitSlop={8}>
                  <AppText variant="caption" style={{ color: colors.danger, fontWeight: "700" }}>Delete all</AppText>
                </Pressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          shows.isPending || !hydrated ? (
            <View style={{ gap: spacing.sm }}><SkeletonRow height={84} /><SkeletonRow height={84} /></View>
          ) : shows.isError ? (
            <ErrorState error={shows.error} onRetry={() => void shows.refetch()} />
          ) : (
            <EmptyState icon="mic-outline" title="No past shows yet" note="When the newsroom offers a recorded broadcast for download, it appears here." />
          )
        }
        ListFooterComponent={shows.isError && rows.length ? <ErrorState error={shows.error} title="Couldn’t load new shows" note="Your downloads still play offline." onRetry={() => void shows.refetch()} /> : undefined}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  header: { gap: spacing.sm, marginBottom: spacing.xs },
  explain: { flexDirection: "row", gap: spacing.sm, backgroundColor: colors.mist, borderRadius: radius.lg, padding: spacing.md },
  storage: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", backgroundColor: colors.surface, borderRadius: radius.card, paddingRight: spacing.sm },
  rowMain: { flex: 1, flexDirection: "row", gap: spacing.md, padding: spacing.md, alignItems: "flex-start" },
  rowPressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  icon: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: colors.mist },
  iconSaved: { backgroundColor: colors.royalSteel },
  offline: { color: colors.success, fontWeight: "700" },
  action: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  progressWrap: { gap: 4, marginTop: 4 },
  track: { height: 4, borderRadius: 2, backgroundColor: "rgba(127,140,170,0.3)", overflow: "hidden" },
  trackFill: { height: 4, backgroundColor: colors.surface },
  trackFillBlue: { height: 4, backgroundColor: colors.royalSteel },
  player: { backgroundColor: colors.navy, borderRadius: radius.card, padding: spacing.lg, gap: spacing.sm },
  playerTop: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  playerClose: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.12)" },
  playerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  playerButtons: { flexDirection: "row", alignItems: "center", gap: spacing.xl },
  playButton: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
