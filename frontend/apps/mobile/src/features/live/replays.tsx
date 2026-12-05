/**
 * "Watch again" on the Live screen: broadcasts the newsroom published as replays.
 *
 * One small read, cached for 15 minutes and never polled. Nothing streams until the
 * reader taps a replay; only one plays at a time, and it stops when the screen loses
 * focus or the app goes to the background (the parent passes `active`).
 */
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { CoverImage } from "../../components/ui/cover-image";
import { RowBoundary } from "../../components/ui/row-boundary";
import { haptic } from "../../lib/haptics";
import { supabase } from "../../lib/supabase";
import { ReplayPlayer } from "./live-player";
import { REPLAY_COLUMNS, REPLAYS_QUERY_KEY, replayLength, toReplays, type LiveReplay } from "./core";

async function fetchReplays(): Promise<LiveReplay[]> {
  const { data, error } = await supabase().from("live_recordings").select(REPLAY_COLUMNS).eq("replay", true)
    .gt("expires_at", new Date().toISOString()).order("recorded_at", { ascending: false }).limit(12);
  if (error) throw new Error(error.message);
  return toReplays(data);
}

export function LiveReplays({ active }: { active: boolean }) {
  const replays = useQuery({
    queryKey: REPLAYS_QUERY_KEY,
    queryFn: fetchReplays,
    staleTime: 15 * 60_000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const [playing, setPlaying] = useState<string | null>(null);
  const list = replays.data ?? [];
  // Quietly absent when there are none or the read failed: the rest of the screen still works.
  if (!list.length) return null;

  return (
    <View style={styles.box}>
      <AppText variant="overline" tone="muted">Watch again</AppText>
      <AppText variant="caption" tone="muted">Recent broadcasts. Video uses data — it starts only when you tap.</AppText>
      {list.map((replay) => (
        <RowBoundary key={replay.id} name="live-replay">
          <View style={styles.item}>
            <View style={styles.media}>
              {playing === replay.id && active ? (
                <ReplayPlayer iframe={replay.iframe} style={styles.fill} />
              ) : (
                <Pressable
                  onPress={() => { haptic.tap(); setPlaying(replay.id); }}
                  accessibilityRole="button"
                  accessibilityLabel={`Play replay: ${replay.title}`}
                  style={({ pressed }) => [styles.fill, pressed && { opacity: 0.88 }]}
                >
                  <CoverImage uri={replay.thumbnail} alt="" style={StyleSheet.absoluteFill} icon="videocam-outline" />
                  <View style={styles.playWrap}>
                    <View style={styles.play}><Ionicons name="play" size={22} color={colors.white} /></View>
                  </View>
                  {replay.durationSeconds ? (
                    <View style={styles.length}><AppText variant="caption" style={styles.lengthText}>{replayLength(replay.durationSeconds)}</AppText></View>
                  ) : null}
                </Pressable>
              )}
            </View>
            <AppText variant="subtitle" numberOfLines={2}>{replay.title}</AppText>
            {replay.recordedAt ? (
              <AppText variant="caption" tone="muted">
                {new Date(replay.recordedAt).toLocaleDateString("en-GB", { timeZone: "Africa/Lagos", day: "numeric", month: "short", year: "numeric" })}
              </AppText>
            ) : null}
          </View>
        </RowBoundary>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm, backgroundColor: colors.white, borderRadius: radius.card, padding: spacing.lg },
  item: { gap: 4, paddingTop: spacing.sm },
  media: { aspectRatio: 16 / 9, borderRadius: radius.md, overflow: "hidden", backgroundColor: colors.midnight },
  fill: { width: "100%", height: "100%" },
  playWrap: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  play: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(10,16,35,0.7)" },
  length: { position: "absolute", right: spacing.sm, bottom: spacing.sm, backgroundColor: "rgba(0,0,0,0.75)", borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  lengthText: { color: colors.white, fontWeight: "700" },
});
