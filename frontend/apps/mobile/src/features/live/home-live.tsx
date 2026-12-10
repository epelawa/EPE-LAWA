/**
 * Live on Home. While the newsroom is on air the card sits at the top of Home
 * and plays the broadcast muted by itself, with Pause and Sound buttons; it
 * disappears when the broadcast ends.
 *
 * Frugal by design (Cloudflare bills every minute watched):
 *  - plays only while Home is on screen and the app is in the foreground;
 *  - a reader who presses Pause is not autoplayed again for that broadcast;
 *  - Data Saver on → lowest quality; staff "paused" → no video at all.
 */
import { railTouch } from "../gestures/store";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { AppState, Pressable, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { openShare } from "../../components/ui/share-sheet";
import { haptic } from "../../lib/haptics";
import { siteLink } from "../../lib/config";
import { isOverdue, playableAs, useLiveNews } from "./live";

// The video player (expo-video, WebView) loads only when a broadcast is actually on —
// not with Home on every launch.
const LivePlayer = lazy(() => import("./live-player").then((m) => ({ default: m.LivePlayer })));
const CameraPlayer = lazy(() => import("./live-player").then((m) => ({ default: m.CameraPlayer })));

const pausedBroadcasts = new Set<string>();

function Control({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => { haptic.select(); onPress(); }}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      style={({ pressed }) => [styles.control, pressed && styles.controlPressed]}
    >
      <Ionicons name={icon} size={18} color={colors.white} />
    </Pressable>
  );
}

function QuickLink({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={() => { haptic.tap(); onPress(); }}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.link, pressed && styles.linkPressed]}
    >
      <Ionicons name={icon} size={15} color={colors.white} />
      <AppText variant="caption" style={styles.linkText}>{label}</AppText>
    </Pressable>
  );
}

export function HomeLive() {
  const router = useRouter();
  const { data } = useLiveNews();
  const broadcast = data?.broadcast ?? null;
  const [focused, setFocused] = useState(true);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [muted, setMuted] = useState(true);
  const [userPaused, setUserPaused] = useState(false);
  const [lowest, setLowest] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useFocusEffect(useCallback(() => {
    setFocused(true);
    return () => setFocused(false);
  }, []));

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setForeground(state === "active"));
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => { sub.remove(); clearInterval(timer); };
  }, []);

  useEffect(() => {
    setUserPaused(broadcast ? pausedBroadcasts.has(broadcast.id) : false);
    setMuted(true);
  }, [broadcast?.id]);

  if (!broadcast) return null;
  const status = isOverdue(broadcast.startedAt, broadcast.maxMinutes, now) ? "ended" : broadcast.status;
  if (status === "ended") return null;
  const playable = playableAs(broadcast);
  const canPlay = status === "live" && playable !== null;
  const mounted = canPlay && focused && foreground;

  const togglePause = () => {
    const next = !userPaused;
    setUserPaused(next);
    if (next) pausedBroadcasts.add(broadcast.id);
    else pausedBroadcasts.delete(broadcast.id);
  };

  return (
    <View style={styles.card} accessibilityLabel={`${status === "live" ? "Live now" : "Live broadcast paused"}: ${broadcast.title}`}>
      {/* Touches on the live picture belong to the player, never to the section swipe. */}
      <View style={styles.stage} onTouchStart={() => railTouch(true)} onTouchEnd={() => railTouch(false)} onTouchCancel={() => railTouch(false)}>
        <Suspense fallback={<View style={styles.poster} />}>
        {mounted && playable === "hls" && broadcast.hls ? (
          <LivePlayer hls={broadcast.hls} muted={muted} paused={userPaused} nativeControls={false} style={styles.video} onQuality={setLowest} />
        ) : mounted && playable === "webrtc" && broadcast.iframe ? (
          <CameraPlayer iframe={broadcast.iframe} muted={muted} paused={userPaused} style={styles.video} />
        ) : (
          <View style={styles.poster}>
            <Ionicons name={status === "paused" ? "pause-circle" : "videocam"} size={30} color={colors.iceBlue} />
            <AppText variant="caption" tone="inverseMuted">{status === "paused" ? "We’ll be right back" : "Live video"}</AppText>
          </View>
        )}
        </Suspense>
        <View style={styles.topRow} pointerEvents="box-none">
          <View style={[styles.badge, status === "paused" && styles.badgePaused]}>
            <View style={[styles.dot, status === "paused" && styles.dotPaused]} />
            <AppText variant="caption" style={[styles.badgeText, status === "paused" && { color: colors.midnight }]}>{status === "live" ? "LIVE" : "PAUSED"}</AppText>
          </View>
          {lowest && mounted ? <View style={styles.saver}><AppText variant="caption" style={styles.saverText}>Data Saver · lowest quality</AppText></View> : null}
        </View>
        {canPlay ? (
          <View style={styles.controls}>
            <Control icon={userPaused ? "play" : "pause"} label={userPaused ? "Play live video" : "Pause live video"} onPress={togglePause} />
            <Control icon={muted ? "volume-mute" : "volume-high"} label={muted ? "Turn sound on" : "Mute"} onPress={() => setMuted((m) => !m)} />
            <Control icon="expand" label="Watch full screen" onPress={() => router.push("/live")} />
          </View>
        ) : null}
      </View>
      <Pressable onPress={() => { haptic.tap(); router.push("/live"); }} accessibilityRole="button" accessibilityLabel={`Open live: ${broadcast.title}`} style={styles.meta}>
        <AppText variant="subtitle" tone="inverse" numberOfLines={2}>{broadcast.title}</AppText>
        <AppText variant="caption" tone="inverseMuted">Live video uses data. Downloads in Past shows play offline.</AppText>
      </Pressable>
      <View style={styles.links}>
        <QuickLink icon="tv-outline" label="Watch" onPress={() => router.push("/live")} />
        <QuickLink icon="share-social-outline" label="Share" onPress={() => openShare({ title: `Live on EPE LAWA: ${broadcast.title}`, url: siteLink("/live"), text: broadcast.title })} />
        <QuickLink icon="download-outline" label="Past shows" onPress={() => router.push("/past-shows")} />
        <QuickLink icon="radio-outline" label="Radio" onPress={() => router.navigate("/(tabs)/radio")} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, overflow: "hidden", backgroundColor: colors.midnight },
  stage: { aspectRatio: 16 / 9, backgroundColor: "#000" },
  video: { width: "100%", height: "100%" },
  poster: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.xs },
  topRow: { position: "absolute", top: spacing.sm, left: spacing.sm, right: spacing.sm, flexDirection: "row", alignItems: "center", gap: spacing.xs },
  badge: { flexDirection: "row", alignItems: "center", gap: spacing.xs, backgroundColor: colors.live, paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.sm },
  badgePaused: { backgroundColor: colors.focus },
  badgeText: { color: colors.white, fontWeight: "800", letterSpacing: 1 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.surface },
  dotPaused: { backgroundColor: colors.midnight },
  saver: { backgroundColor: "rgba(10,16,35,0.7)", paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: radius.sm },
  saverText: { color: colors.white, fontWeight: "600" },
  controls: { position: "absolute", right: spacing.sm, bottom: spacing.sm, flexDirection: "row", gap: spacing.sm },
  control: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(10,16,35,0.62)", borderWidth: StyleSheet.hairlineWidth, borderColor: "rgba(255,255,255,0.35)" },
  controlPressed: { transform: [{ scale: 0.92 }], backgroundColor: "rgba(10,16,35,0.85)" },
  meta: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, gap: 2 },
  links: { flexDirection: "row", flexWrap: "wrap", gap: spacing.xs, padding: spacing.md },
  link: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: spacing.md, minHeight: 36, borderRadius: radius.pill, backgroundColor: "rgba(255,255,255,0.12)" },
  linkPressed: { transform: [{ scale: 0.96 }], backgroundColor: "rgba(255,255,255,0.2)" },
  linkText: { color: colors.white, fontWeight: "700" },
});
