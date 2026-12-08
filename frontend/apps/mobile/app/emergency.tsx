/**
 * Emergency help — works offline. One-tap calls to Lagos emergency lines,
 * "send my location" to family over any app, and Map AI shortcuts to the
 * nearest hospital or police station. Nothing is sent to EPE LAWA.
 */
import { useState } from "react";
import { Linking, Pressable, StyleSheet, View } from "react-native";
import { ScrollView } from "../src/components/ui/scroll";
import { useRouter } from "expo-router";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../src/theme";
import { AppText } from "../src/components/ui/text";
import { DetailHeader, DETAIL_BAR_HEIGHT } from "../src/components/ui/detail-header";
import { openShare } from "../src/components/ui/share-sheet";
import { showToast } from "../src/components/ui/dialog";
import { haptic } from "../src/lib/haptics";

type Icon = keyof typeof Ionicons.glyphMap;

const LINES: { number: string; title: string; note: string; icon: Icon }[] = [
  { number: "112", title: "Emergency — all services", note: "Police, fire and ambulance. Free from any phone, even without airtime.", icon: "alert-circle" },
  { number: "767", title: "Lagos State emergency", note: "Lagos toll-free line for accidents, fire, flooding and building collapse.", icon: "call" },
];

const NEARBY: { label: string; question: string; icon: Icon }[] = [
  { label: "Nearest hospital", question: "Where is the nearest hospital to me and how do I get there quickly?", icon: "medkit-outline" },
  { label: "Nearest police station", question: "Where is the nearest police station to me?", icon: "shield-outline" },
  { label: "Nearest fire station", question: "Where is the nearest fire service station to me?", icon: "flame-outline" },
  { label: "Nearest pharmacy", question: "Where is the nearest pharmacy open now near me?", icon: "bandage-outline" },
];

/** How old a last-known fix may be before we refuse to share it as "my location". */
const LAST_FIX_MAX_AGE_MS = 3 * 60_000;

export default function EmergencyScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [locating, setLocating] = useState(false);

  const call = (number: string) => {
    haptic.warning();
    void Linking.openURL(`tel:${number}`).catch(() => showToast(`Dial ${number} from your phone app`, { icon: "call-outline" }));
  };

  const sendLocation = async () => {
    haptic.tap();
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        showToast("Allow location for EPE LAWA to share where you are", { icon: "location-outline" });
        return;
      }
      setLocating(true);
      const fix = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.LocationAccuracy.High }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
      ]);
      // Fallback only to a recent, reasonably accurate fix; an old one could send help to the wrong place.
      const recent = fix ? null : await Location.getLastKnownPositionAsync({ maxAge: LAST_FIX_MAX_AGE_MS, requiredAccuracy: 200 }).catch(() => null);
      const position = fix ?? recent;
      if (!position) {
        showToast("Couldn’t find your location. Try near a window or outside.", { icon: "location-outline" });
        return;
      }
      const { latitude, longitude } = position.coords;
      const url = `https://maps.google.com/?q=${latitude.toFixed(6)},${longitude.toFixed(6)}`;
      if (fix) {
        openShare({ title: "My location", url, text: "I need help. This is where I am right now:" });
      } else {
        const minutes = Math.max(1, Math.round((Date.now() - position.timestamp) / 60_000));
        openShare({ title: "My last known location", url, text: `I need help. My phone last found my location about ${minutes} min ago, near here:` });
      }
    } catch {
      showToast("Location isn’t available right now", { icon: "location-outline" });
    } finally {
      setLocating(false);
    }
  };

  return (
    <View style={styles.screen}>
      <DetailHeader title="Emergency help" />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + DETAIL_BAR_HEIGHT + spacing.sm, paddingBottom: insets.bottom + spacing.xxl, paddingHorizontal: spacing.lg, gap: spacing.lg }}>
        <AppText variant="body" tone="soft">If someone is in danger, call now. These lines work without data, and 112 works without airtime.</AppText>

        {LINES.map((line) => (
          <Pressable
            key={line.number}
            onPress={() => call(line.number)}
            accessibilityRole="button"
            accessibilityLabel={`Call ${line.number}, ${line.title}`}
            style={({ pressed }) => [styles.line, pressed && styles.pressed]}
          >
            <View style={styles.lineIcon}><Ionicons name={line.icon} size={24} color={colors.white} /></View>
            <View style={styles.flex}>
              <AppText variant="headline" tone="inverse">{line.number}</AppText>
              <AppText variant="subtitle" tone="inverse">{line.title}</AppText>
              <AppText variant="caption" tone="inverseMuted">{line.note}</AppText>
            </View>
            <Ionicons name="call" size={22} color={colors.white} />
          </Pressable>
        ))}

        <Pressable onPress={() => void sendLocation()} disabled={locating} accessibilityRole="button" style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
          <Ionicons name="navigate-circle-outline" size={28} color={colors.royalSteel} />
          <View style={styles.flex}>
            <AppText variant="subtitle">{locating ? "Finding your location…" : "Send my location"}</AppText>
            <AppText variant="caption">Share a map pin with family or a rescuer on WhatsApp, SMS or any app.</AppText>
          </View>
        </Pressable>

        <View style={styles.group}>
          <AppText variant="label" tone="muted">Find help nearby with Map AI</AppText>
          {NEARBY.map((item) => (
            <Pressable
              key={item.label}
              onPress={() => { haptic.tap(); router.push({ pathname: "/map-ai", params: { q: item.question } }); }}
              accessibilityRole="button"
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <Ionicons name={item.icon} size={20} color={colors.royalSteel} />
              <AppText variant="body" style={styles.flex}>{item.label}</AppText>
              <Ionicons name="chevron-forward" size={18} color={colors.inkMuted} />
            </Pressable>
          ))}
        </View>

        <View style={styles.tips}>
          <AppText variant="subtitle">While you wait</AppText>
          <AppText variant="small" tone="soft">• Say clearly where you are: town, street and a landmark (a church, mosque, school or market).</AppText>
          <AppText variant="small" tone="soft">• Keep your phone line free so responders can call back.</AppText>
          <AppText variant="small" tone="soft">• During flooding, avoid moving water and stay away from fallen power lines.</AppText>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.cloud },
  flex: { flex: 1, gap: 2 },
  pressed: { opacity: 0.85 },
  line: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, borderRadius: radius.card, backgroundColor: colors.live, minHeight: 88 },
  lineIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.2)", alignItems: "center", justifyContent: "center" },
  card: { flexDirection: "row", alignItems: "center", gap: spacing.md, padding: spacing.lg, borderRadius: radius.card, backgroundColor: colors.surface },
  group: { backgroundColor: colors.surface, borderRadius: radius.card, padding: spacing.lg, gap: spacing.xs },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 48 },
  tips: { gap: spacing.xs, padding: spacing.lg, borderRadius: radius.card, backgroundColor: colors.warningSoft },
});

export { RouteErrorBoundary as ErrorBoundary } from "../src/components/ui/route-error";
