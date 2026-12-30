/** Live discovery only. Home never mounts a billable video player. */
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { AppText } from "../../components/ui/text";
import { haptic } from "../../lib/haptics";
import { isOverdue, useLiveNews } from "./live";

export function HomeLive() {
  const router = useRouter();
  const { data } = useLiveNews();
  const broadcast = data?.broadcast ?? null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(timer); }, []);
  if (!broadcast || isOverdue(broadcast.startedAt, broadcast.maxMinutes, now) || broadcast.status === "ended") return null;
  return <Pressable accessibilityRole="button" accessibilityLabel={`Open live: ${broadcast.title}`} onPress={() => { haptic.tap(); router.push("/live"); }} style={styles.card}>
    <View style={[styles.poster, { minHeight: 120 }]}>
      <Ionicons name={broadcast.status === "paused" ? "pause-circle" : "videocam"} size={30} color={colors.iceBlue} />
      <AppText variant="subtitle" tone="inverse">{broadcast.title}</AppText>
      <AppText variant="caption" tone="inverseMuted">{broadcast.status === "paused" ? "Broadcast paused" : "Open Live, then tap Watch. No video plays on Home."}</AppText>
    </View>
  </Pressable>;
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, overflow: "hidden", backgroundColor: colors.midnight },
  poster: { alignItems: "center", justifyContent: "center", padding: spacing.lg, gap: spacing.sm },
});
