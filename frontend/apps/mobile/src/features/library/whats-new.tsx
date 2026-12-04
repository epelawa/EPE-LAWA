/**
 * "What's new" — shown once after the app updates (never on a fresh install).
 * Static, bundled copy: no network.
 */
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, spacing } from "../../theme";
import { Sheet } from "../../components/ui/sheet";
import { AppText } from "../../components/ui/text";
import { Button } from "../../components/ui/button";
import { APP_VERSION } from "../../lib/config";
import { useLibrary } from "./store";
import { usePrefs } from "./prefs";

type Icon = keyof typeof Ionicons.glyphMap;

export const WHATS_NEW: { icon: Icon; title: string; note: string }[] = [
  { icon: "videocam", title: "EPE LAWA Live", note: "Watch the newsroom live from Epe, with a breaking-news ticker on your home screen." },
  { icon: "volume-high", title: "Listen to stories", note: "Tap the speaker on any story and your phone reads it aloud." },
  { icon: "bookmark", title: "Continue where you left off", note: "Stories remember how far you read." },
  { icon: "chatbox-ellipses", title: "Share a quote", note: "Press and hold a paragraph to share just that part." },
  { icon: "medkit", title: "Emergency help", note: "One-tap 112 and 767, send your location, find the nearest hospital." },
  { icon: "cellular", title: "Data saver", note: "Load story pictures only on Wi-Fi. Turn it on in your profile." },
];

export function WhatsNew() {
  const loaded = usePrefs((s) => s.loaded);
  const seen = usePrefs((s) => s.whatsNewSeen);
  const markSeen = usePrefs((s) => s.markWhatsNewSeen);
  const libraryLoaded = useLibrary((s) => s.loaded);
  const hasHistory = useLibrary((s) => s.recent.length > 0 || s.saved.length > 0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!loaded || !libraryLoaded || seen === APP_VERSION) return;
    // Fresh installs skip the sheet: everything is new to them anyway.
    if (seen === null && !hasHistory) {
      markSeen(APP_VERSION);
      return;
    }
    const timer = setTimeout(() => setOpen(true), 1200);
    return () => clearTimeout(timer);
  }, [loaded, libraryLoaded, seen, hasHistory, markSeen]);

  const close = () => {
    setOpen(false);
    markSeen(APP_VERSION);
  };

  return (
    <Sheet visible={open} onClose={close} title="What’s new" subtitle={`EPE LAWA ${APP_VERSION}`}>
      <View style={styles.list}>
        {WHATS_NEW.map((item) => (
          <View key={item.title} style={styles.item}>
            <View style={styles.icon}><Ionicons name={item.icon} size={18} color={colors.royalSteel} /></View>
            <View style={styles.flex}>
              <AppText variant="subtitle">{item.title}</AppText>
              <AppText variant="caption">{item.note}</AppText>
            </View>
          </View>
        ))}
        <Button label="Got it" onPress={close} fullWidth />
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md, paddingBottom: spacing.md },
  item: { flexDirection: "row", gap: spacing.md, alignItems: "flex-start" },
  icon: { width: 36, height: 36, borderRadius: radius.md, backgroundColor: colors.mist, alignItems: "center", justifyContent: "center" },
  flex: { flex: 1, gap: 2 },
});
