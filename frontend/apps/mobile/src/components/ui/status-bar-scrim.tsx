import { StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useSegments } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../../theme";
import { theme } from "../../theme/mode";
import { LAUNCH_WHITE } from "./animated-splash";

/**
 * The strip behind the phone's clock, battery and signal icons blends with the
 * top of each screen (owner brief): screens that open on a navy masthead or
 * hero get a navy strip with white icons; every other screen gets a light
 * strip in its own background colour with dark icons. Android draws apps
 * edge-to-edge, so the strip is painted by the app (exactly the status-bar
 * height) instead of relying on a per-device status-bar colour.
 */

/** Screens whose top edge is a navy masthead or hero (route paths without groups). */
export const NAVY_TOP_ROUTES = new Set([
  "(tabs)/home",
  "(tabs)/radio",
  "article/[slug]",
  "chats/[id]",
  "business/[slug]",
  "member/[slug]",
  "person/[slug]",
  "weather",
]);

export type StatusTone = { band: string; icons: "light" | "dark" };

/** The strip for a route, from its expo-router segments. */
export function statusToneFor(segments: readonly string[]): StatusTone {
  const path = segments.filter((segment) => segment !== "index").join("/");
  const top = segments[0] === "(tabs)" ? `(tabs)/${segments[1] ?? "home"}` : path;
  if (NAVY_TOP_ROUTES.has(top) || NAVY_TOP_ROUTES.has(path)) return { band: colors.midnight, icons: "light" };
  // Tab pages sit on the light "cloud" background; stack screens have white headers.
  return { band: segments[0] === "(tabs)" ? colors.cloud : colors.surface, icons: theme.dark ? "light" : "dark" };
}

export function StatusBarScrim({ launching = false }: { launching?: boolean }) {
  const insets = useSafeAreaInsets();
  const segments = useSegments() as string[];
  // During the launch animation the strip is the same white as the splash.
  const tone: StatusTone = launching ? { band: LAUNCH_WHITE, icons: "dark" } : statusToneFor(segments);
  return (
    <>
      <StatusBar style={tone.icons} hidden={false} animated />
      {insets.top > 0 ? <View pointerEvents="none" style={[styles.band, { height: insets.top, backgroundColor: tone.band }]} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  band: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 1000, elevation: 1000 },
});
