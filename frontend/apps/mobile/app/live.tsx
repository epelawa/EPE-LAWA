/**
 * EPE LAWA Live — watch the newsroom's Cloudflare Stream broadcast.
 *
 * Frugal with data and Stream minutes: the video loads only when the reader
 * taps Watch, is released while staff have paused, stops when the app goes to
 * the background, and is dropped when the broadcast ends. Status and likes
 * arrive over Realtime (see features/live/live.ts) — no polling.
 */
import { useCallback, useEffect, useState } from "react";
import { AppState, RefreshControl, StyleSheet, View, Pressable } from "react-native";
import { ScrollView } from "../src/components/ui/scroll";
import { useFocusEffect, useRouter, type Href } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { Button } from "../src/components/ui/button";
import { DetailHeader, DETAIL_BAR_HEIGHT } from "../src/components/ui/detail-header";
import { EmptyState, ErrorState } from "../src/components/ui/state-views";
import { openShare } from "../src/components/ui/share-sheet";
import { haptic } from "../src/lib/haptics";
import { siteLink } from "../src/lib/config";
import { CameraPlayer, LivePlayer } from "../src/features/live/live-player";
import { LiveReplays } from "../src/features/live/replays";
import { hasLiked, isOverdue, likeBroadcast, LIVE_QUERY_KEY, onAirFor, playableAs, tickerRoute, useActiveTicker, useLiveNews, type LiveSnapshot } from "../src/features/live/live";

export default function LiveScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const client = useQueryClient();
  const live = useLiveNews();
  const [watching, setWatching] = useState(false);
  const [liked, setLiked] = useState(false);
  // Replays play only while this screen is visible and the app is in the foreground.
  const [visible, setVisible] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const broadcast = live.data?.broadcast ?? null;
  const ticker = useActiveTicker(live.data?.ticker);
  const status = broadcast ? (isOverdue(broadcast.startedAt, broadcast.maxMinutes, now) ? "ended" : broadcast.status) : null;

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") setWatching(false); // release the stream in the background
      setVisible(state === "active");
    });
    return () => { clearInterval(timer); sub.remove(); };
  }, []);

  // Opening a headline pushes a screen on top: release the stream while this one is hidden.
  useFocusEffect(useCallback(() => () => setWatching(false), []));
  useFocusEffect(useCallback(() => {
    setVisible(true);
    return () => setVisible(false);
  }, []));

  useEffect(() => {
    if (status !== "live") setWatching(false);
  }, [status]);

  useEffect(() => {
    let alive = true;
    if (broadcast) void hasLiked(broadcast.id).then((value) => { if (alive) setLiked(value); });
    return () => { alive = false; };
  }, [broadcast?.id]);

  async function like() {
    if (!broadcast || liked) return;
    haptic.select();
    setLiked(true);
    client.setQueryData<LiveSnapshot>(LIVE_QUERY_KEY, (current) => current?.broadcast ? { ...current, broadcast: { ...current.broadcast, likes: current.broadcast.likes + 1 } } : current);
    const total = await likeBroadcast(broadcast.id);
    if (typeof total === "number") client.setQueryData<LiveSnapshot>(LIVE_QUERY_KEY, (current) => current?.broadcast ? { ...current, broadcast: { ...current.broadcast, likes: total } } : current);
  }

  return (
    <View style={styles.screen}>
      <DetailHeader title="EPE LAWA Live" />
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT, paddingBottom: insets.bottom + spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.lg }}
        refreshControl={<RefreshControl refreshing={live.isRefetching} onRefresh={() => void live.refetch()} tintColor={colors.royalSteel} />}
      >
        <View style={styles.stage}>
          {watching && status === "live" && playableAs(broadcast) === "hls" && broadcast?.hls ? (
            <LivePlayer hls={broadcast.hls} style={styles.video} />
          ) : watching && status === "live" && playableAs(broadcast) === "webrtc" && broadcast?.iframe ? (
            <CameraPlayer iframe={broadcast.iframe} style={styles.video} />
          ) : (
            <View style={styles.poster}>
              {status === "live" ? (
                <>
                  <View style={styles.badge}><View style={styles.dot} /><AppText variant="caption" style={styles.badgeText}>LIVE</AppText></View>
                  <Pressable
                    onPress={() => { haptic.tap(); setWatching(true); }}
                    accessibilityRole="button"
                    accessibilityLabel="Watch live"
                    style={({ pressed }) => [styles.play, pressed && { opacity: 0.85 }]}
                    disabled={!playableAs(broadcast)}
                  >
                    <Ionicons name="play" size={22} color={colors.midnight} />
                    <AppText variant="subtitle" style={{ color: colors.midnight }}>Watch live</AppText>
                  </Pressable>
                  <AppText variant="caption" tone="inverseMuted" style={styles.center}>Live video uses data. It starts only when you tap and stops when you leave the app.{playableAs(broadcast) === "hls" ? " Data Saver plays the lowest quality." : ""}</AppText>
                </>
              ) : status === "paused" ? (
                <>
                  <View style={[styles.badge, styles.badgePaused]}><AppText variant="caption" style={[styles.badgeText, { color: colors.midnight }]}>PAUSED</AppText></View>
                  <AppText variant="title" tone="inverse">We’ll be right back</AppText>
                  <AppText variant="caption" tone="inverseMuted" style={styles.center}>Stay here — the broadcast resumes on this screen by itself.</AppText>
                </>
              ) : (
                <>
                  <Ionicons name="videocam-outline" size={34} color={colors.iceBlue} />
                  <AppText variant="title" tone="inverse" style={styles.center}>{status === "ended" ? "This broadcast has ended" : "We’re not live right now"}</AppText>
                  <AppText variant="caption" tone="inverseMuted" style={styles.center}>
                    {status === "ended" ? "Thanks for watching. Keep news alerts on to hear when we go live again." : "When the newsroom goes live from Epe, the video appears here automatically — no need to refresh."}
                  </AppText>
                </>
              )}
            </View>
          )}
        </View>

        {live.isError && !live.data ? <ErrorState error={live.error} onRetry={() => void live.refetch()} /> : null}

        {broadcast && status !== "ended" ? (
          <View style={styles.info}>
            <AppText variant="headline">{broadcast.title}</AppText>
            {broadcast.summary ? <AppText variant="body" tone="soft">{broadcast.summary}</AppText> : null}
            <View style={styles.actions}>
              <Button label={`${liked ? "Liked" : "Like"} · ${broadcast.likes.toLocaleString("en-NG")}`} icon={liked ? "heart" : "heart-outline"} variant={liked ? "primary" : "secondary"} size="sm" onPress={() => void like()} disabled={liked} />
              <Button label="Share" icon="share-social-outline" variant="secondary" size="sm" onPress={() => openShare({ title: `Live on EPE LAWA: ${broadcast.title}`, url: siteLink("/live"), text: broadcast.title })} />
              {broadcast.startedAt ? <AppText variant="caption" tone="muted">On air for {onAirFor(broadcast.startedAt, now)}</AppText> : null}
            </View>
          </View>
        ) : null}

        <LiveReplays active={visible} />

        <Pressable
          onPress={() => { haptic.tap(); router.push("/past-shows"); }}
          accessibilityRole="button"
          accessibilityLabel="Past shows: download recordings to listen offline"
          style={({ pressed }) => [styles.pastShows, pressed && { transform: [{ scale: 0.98 }] }]}
        >
          <Ionicons name="download-outline" size={22} color={colors.royalSteel} />
          <View style={{ flex: 1 }}>
            <AppText variant="subtitle">Past shows</AppText>
            <AppText variant="caption" tone="muted">Live needs data. Downloads are recordings you can play offline.</AppText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} />
        </Pressable>

        <View style={styles.headlines}>
          <AppText variant="label" tone="muted">Headlines</AppText>
          {ticker.length ? ticker.map((line) => {
            const route = tickerRoute(line.url);
            return (
              <Pressable key={line.id} disabled={!route} onPress={route ? () => router.push(route as Href) : undefined} accessibilityRole={route ? "link" : "text"} style={styles.headline}>
                <View style={[styles.tone, line.tone === "update" && styles.toneUpdate, line.tone === "live" && styles.toneLive]}>
                  <AppText variant="caption" style={[styles.toneText, line.tone === "update" && { color: colors.midnight }]}>{line.tone.toUpperCase()}</AppText>
                </View>
                <AppText variant="body" style={{ flex: 1 }}>{line.text}</AppText>
                {route ? <Ionicons name="chevron-forward" size={16} color={colors.inkMuted} /> : null}
              </Pressable>
            );
          }) : (
            <EmptyState icon="megaphone-outline" title="No breaking headlines" note="When the newsroom posts a breaking line it scrolls on your home screen and is listed here." />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  stage: { aspectRatio: 16 / 9, borderRadius: radius.card, overflow: "hidden", backgroundColor: colors.midnight },
  video: { width: "100%", height: "100%" },
  poster: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.sm, padding: spacing.lg },
  center: { textAlign: "center" },
  badge: { flexDirection: "row", alignItems: "center", gap: spacing.xs, backgroundColor: colors.live, paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.sm },
  badgePaused: { backgroundColor: colors.focus },
  badgeText: { color: colors.white, fontWeight: "800", letterSpacing: 1 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.surface },
  play: { flexDirection: "row", alignItems: "center", gap: spacing.sm, backgroundColor: colors.surface, paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: radius.pill, minHeight: 48 },
  info: { gap: spacing.sm },
  actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
  pastShows: { flexDirection: "row", alignItems: "center", gap: spacing.md, backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, minHeight: 64 },
  headlines: { gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg },
  headline: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
  tone: { backgroundColor: colors.live, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2 },
  toneUpdate: { backgroundColor: colors.focus },
  toneLive: { backgroundColor: colors.midnight },
  toneText: { color: colors.white, fontWeight: "800", fontSize: 10, letterSpacing: 0.6 },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
